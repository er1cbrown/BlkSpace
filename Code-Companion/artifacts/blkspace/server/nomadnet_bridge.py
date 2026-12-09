#!/usr/bin/env python3
"""Headless NomadNet / LXMF bridge for BlkSpace Route B.

Three jobs, all opt-in and all under the BlkSpace app-data folder:

  --probe                 say whether RNS + LXMF import on this machine
  --serve                 run an LXMF delivery identity and save attachments
  --list NODE             ask a NomadNet node for the /file/ links on its index
  --fetch NODE NAME       download one file from that node into the inbox

Every result is one JSON object per line on stdout, so the Node side never
has to parse RNS's log chatter. This never touches the Nostr key folder and
never writes a destination hash next to those keys.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import threading
import time
import urllib.parse

ROOT_DEFAULT = os.path.join(os.path.expanduser("~"), ".local", "share", "blkspace", "nomadnet")
NAME_SAFE = re.compile(r"[^A-Za-z0-9._ -]+")
FILE_LINK = re.compile(r"/file/([^\s`\]\)\"'<>]+)")
NODE_RE = re.compile(r"^[0-9a-f]{32}$")
MAX_NAME = 120


def emit(**row):
    print(json.dumps(row, separators=(",", ":")), flush=True)


def safe_name(raw):
    name = os.path.basename(str(raw or "").replace("\\", "/")).strip()
    name = NAME_SAFE.sub("_", name).lstrip(".")
    if not name:
        name = "attachment"
    if len(name) > MAX_NAME:
        stem, dot, ext = name.rpartition(".")
        if dot and len(ext) <= 8:
            name = stem[: MAX_NAME - len(ext) - 1] + "." + ext
        else:
            name = name[:MAX_NAME]
    return name


def unique_path(folder, name):
    target = os.path.join(folder, name)
    counter = 0
    while os.path.exists(target):
        counter += 1
        stem, dot, ext = name.rpartition(".")
        if dot and len(ext) <= 8:
            target = os.path.join(folder, f"{stem}.{counter}.{ext}")
        else:
            target = os.path.join(folder, f"{name}.{counter}")
    return target


def paths(root):
    return {
        "root": root,
        "identity": os.path.join(root, "identity"),
        "lxmf": os.path.join(root, "lxmf"),
        "inbox": os.path.join(root, "inbox"),
    }


def load_identity(rns, where):
    os.makedirs(os.path.dirname(where), exist_ok=True)
    identity = None
    if os.path.isfile(where):
        identity = rns.Identity.from_file(where)
    if identity is None:
        identity = rns.Identity()
        identity.to_file(where)
    return identity


def hex_of(value):
    return value.hex() if isinstance(value, (bytes, bytearray)) else str(value)


# ---------------------------------------------------------------- serve


def serve(root, rnsconfig):
    import RNS
    import LXMF

    p = paths(root)
    os.makedirs(p["inbox"], exist_ok=True)
    os.makedirs(p["lxmf"], exist_ok=True)
    RNS.Reticulum(configdir=rnsconfig)
    identity = load_identity(RNS, p["identity"])

    router = LXMF.LXMRouter(identity=identity, storagepath=p["lxmf"])
    local = router.register_delivery_identity(identity, display_name="BlkSpace inbox")

    def on_delivery(message):
        try:
            attachments = (message.get_fields() or {}).get(LXMF.FIELD_FILE_ATTACHMENTS, []) or []
            saved = []
            for raw_name, data in attachments:
                name = safe_name(raw_name)
                target = unique_path(p["inbox"], name)
                with open(target, "wb") as handle:
                    handle.write(data if isinstance(data, (bytes, bytearray)) else bytes(data))
                saved.append({"name": os.path.basename(target), "bytes": os.path.getsize(target)})
            content = ""
            try:
                content = message.content_as_string() or ""
            except Exception:
                content = ""
            stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(message.timestamp or time.time()))
            receipt = {
                "from": hex_of(message.source_hash),
                "at": stamp,
                "title": (message.title_as_string() if message.title else ""),
                "text": content,
                "files": saved,
            }
            receipt_path = unique_path(p["inbox"], f"message-{hex_of(message.hash)[:16]}.json")
            with open(receipt_path, "w", encoding="utf-8") as handle:
                json.dump(receipt, handle, indent=2)
            emit(event="received", from_=receipt["from"], at=stamp, files=saved, inbox=p["inbox"])
        except Exception as error:  # keep the daemon alive
            emit(event="error", detail=str(error))

    router.register_delivery_callback(on_delivery)
    router.announce(local.hash)
    emit(event="ready", address=hex_of(local.hash), inbox=p["inbox"], root=p["root"])

    # A client that joins right after us missed the first announce, and the
    # default repeat is 30 minutes. Burst a little, then settle.
    gap = max(5, int(os.environ.get("BLKSPACE_NOMADNET_ANNOUNCE_SECONDS", "1800")))
    burst = [time.time() + 3, time.time() + 12, time.time() + 30]
    last = time.time()
    while True:
        time.sleep(1)
        now = time.time()
        if burst and now >= burst[0]:
            burst.pop(0)
            router.announce(local.hash)
            last = now
        elif now - last > gap:
            router.announce(local.hash)
            last = now


# ---------------------------------------------------------------- fetch


def node_destination(RNS, node_hex, timeout):
    if not NODE_RE.match(node_hex):
        raise ValueError("That is not a 32-character node hash.")
    raw = bytes.fromhex(node_hex)
    if not RNS.Transport.has_path(raw):
        RNS.Transport.request_path(raw)
        deadline = time.time() + timeout
        while not RNS.Transport.has_path(raw):
            if time.time() > deadline:
                raise TimeoutError("No path to that node yet. It may be offline or not announcing.")
            time.sleep(0.25)
    identity = RNS.Identity.recall(raw)
    if identity is None:
        deadline = time.time() + timeout
        while identity is None:
            if time.time() > deadline:
                raise LookupError("The node's public key is not known yet. Wait for its announce.")
            time.sleep(0.25)
            identity = RNS.Identity.recall(raw)
    return RNS.Destination(
        identity, RNS.Destination.OUT, RNS.Destination.SINGLE, "nomadnetwork", "node"
    )


def open_link(RNS, destination, timeout):
    made = threading.Event()
    state = {}

    def on_established(link):
        state["link"] = link
        made.set()

    link = RNS.Link(destination, established_callback=on_established)
    if not made.wait(timeout):
        try:
            link.teardown()
        finally:
            raise TimeoutError("The node did not accept the link in time.")
    return state["link"]


def request(RNS, link, path, timeout):
    done = threading.Event()
    state = {}

    def on_response(receipt):
        state["receipt"] = receipt
        done.set()

    def on_failed(receipt):
        state["failed"] = True
        done.set()

    link.request(path, response_callback=on_response, failed_callback=on_failed, timeout=timeout)
    if not done.wait(timeout + 5):
        raise TimeoutError("The node did not answer that request.")
    if state.get("failed") or "receipt" not in state:
        raise RuntimeError("The node refused that path.")
    receipt = state["receipt"]
    if getattr(receipt, "status", None) not in (None, RNS.RequestReceipt.READY):
        raise RuntimeError("The node returned no usable answer.")
    return receipt


def response_bytes(RNS, receipt):
    """Return (name_or_None, bytes) for any of the response shapes RNS uses."""
    response = receipt.response
    if isinstance(response, (bytes, bytearray)):
        return None, bytes(response)
    if isinstance(response, tuple) and len(response) == 2:
        return safe_name(response[0]), bytes(response[1])
    name = None
    metadata = getattr(receipt, "metadata", None)
    if isinstance(metadata, dict) and metadata.get("name"):
        name = safe_name(metadata["name"])
    if hasattr(response, "read"):
        data = response.read()
        try:
            response.close()
        except Exception:
            pass
        temp = getattr(response, "name", None)
        if temp and os.path.isfile(temp):
            try:
                os.unlink(temp)
            except OSError:
                pass
        return name, bytes(data)
    raise RuntimeError("Unknown response type from the node.")


def list_node(root, rnsconfig, node_hex, timeout):
    import RNS

    RNS.Reticulum(configdir=rnsconfig)
    destination = node_destination(RNS, node_hex, timeout)
    link = open_link(RNS, destination, timeout)
    try:
        receipt = request(RNS, link, "/page/index.mu", timeout)
        _, page = response_bytes(RNS, receipt)
        text = page.decode("utf-8", "replace")
        names, seen = [], set()
        for hit in FILE_LINK.findall(text):
            name = urllib.parse.unquote(hit).strip("/")
            base = safe_name(name)
            if base in seen:
                continue
            seen.add(base)
            names.append(base)
        emit(ok=True, node=node_hex, files=names)
    finally:
        link.teardown()


def fetch_file(root, rnsconfig, node_hex, name, timeout):
    import RNS

    p = paths(root)
    os.makedirs(p["inbox"], exist_ok=True)
    RNS.Reticulum(configdir=rnsconfig)
    destination = node_destination(RNS, node_hex, timeout)
    link = open_link(RNS, destination, timeout)
    try:
        wanted = safe_name(name)
        path = "/file/" + urllib.parse.quote(wanted)
        receipt = request(RNS, link, path, timeout)
        reported, data = response_bytes(RNS, receipt)
        target = unique_path(p["inbox"], reported or wanted)
        with open(target, "wb") as handle:
            handle.write(data)
        emit(ok=True, node=node_hex, name=os.path.basename(target), bytes=len(data), inbox=p["inbox"])
    finally:
        link.teardown()


# ---------------------------------------------------------------- main


def main():
    parser = argparse.ArgumentParser(description="BlkSpace NomadNet bridge")
    parser.add_argument("--root", default=os.environ.get("BLKSPACE_NOMADNET_DIR") or ROOT_DEFAULT)
    parser.add_argument("--rnsconfig", default=None)
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--list", metavar="NODE")
    parser.add_argument("--fetch", nargs=2, metavar=("NODE", "NAME"))
    parser.add_argument("--timeout", type=int, default=20)
    args = parser.parse_args()

    p = paths(args.root)
    os.makedirs(p["root"], exist_ok=True)

    if args.probe:
        try:
            import RNS  # noqa: F401
            import LXMF  # noqa: F401
            emit(ok=True, rns=True, lxmf=True, root=p["root"], inbox=p["inbox"])
        except Exception as error:
            emit(ok=False, rns=False, lxmf=False, detail=str(error))
        return 0

    try:
        if args.serve:
            serve(p["root"], args.rnsconfig)
        elif args.list:
            list_node(p["root"], args.rnsconfig, args.list.strip().lower(), args.timeout)
        elif args.fetch:
            fetch_file(
                p["root"], args.rnsconfig, args.fetch[0].strip().lower(), args.fetch[1], args.timeout
            )
        else:
            emit(ok=False, detail="Nothing to do. Use --probe, --serve, --list or --fetch.")
            return 2
    except Exception as error:
        emit(ok=False, detail=str(error))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
