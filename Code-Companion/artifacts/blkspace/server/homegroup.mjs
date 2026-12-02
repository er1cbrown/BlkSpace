import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  createYardGroupInvite,
  pinsMatch,
} from "../src/lib/homegroup-oss.ts";


export function createHomeGroupStore({ file } = {}) {
  let invite = null;

  function load() {
    if (!file || !existsSync(file)) return;
    try {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      if (raw?.pin && raw?.guidName) invite = raw;
    } catch {
      invite = null;
    }
  }

  function save() {
    if (!file || !invite) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(invite, null, 2));
    } catch {
      /* disk */
    }
  }

  load();

  return {
    get() {
      return invite;
    },
    publicView() {
      if (!invite) return { ok: true, joined: false, invite: null };
      return {
        ok: true,
        joined: true,
        invite: {
          wsdType: invite.wsdType,
          spec: invite.spec,
          guidName: invite.guidName,
          owner: invite.owner,
          networkName: invite.networkName,
          share: invite.share,
          smb: invite.smb,
          createdAt: invite.createdAt,
        },
      };
    },
    create(input = {}) {
      invite = createYardGroupInvite(input);
      save();
      return invite;
    },
    join(pin) {
      if (!invite) return { ok: false, error: "No yard group on this host yet." };
      if (!pinsMatch(String(pin || ""), invite.pin)) {
        return { ok: false, error: "Wrong PIN." };
      }
      return { ok: true, invite: this.publicView().invite, smb: invite.smb };
    },
  };
}
