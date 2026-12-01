/*
 * BlkSpace yard ping — new software for a softmodded PS2.
 *
 * Hosts a GET of /console.html?who=&game=&box=ps2&via=lan so the Pi lobby
 * shows this box. Does not run retail ISOs or convert Xbox discs.
 *
 * Host (CI):  make host && ./yard-ping 127.0.0.1 24442 weix homebrew
 * PS2 ELF:    docker run --rm -v "$PWD":/src -w /src ps2dev/ps2dev make elf
 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef _EE
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
#endif

static void encode(char *out, size_t cap, const char *in)
{
  static const char hex[] = "0123456789ABCDEF";
  size_t n = 0;
  for (; *in && n + 4 < cap; in++) {
    unsigned char c = (unsigned char)*in;
    if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
        (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.' ||
        c == ':' || c == ' ') {
      if (c == ' ')
        c = '+';
      out[n++] = (char)c;
    } else {
      out[n++] = '%';
      out[n++] = hex[c >> 4];
      out[n++] = hex[c & 15];
    }
  }
  out[n] = 0;
}

int yard_ping_path(char *out, size_t cap, const char *who, const char *game,
                   const char *box, const char *via)
{
  char w[48], g[96];
  if (!who || !game || !who[0] || !game[0])
    return 0;
  encode(w, sizeof w, who);
  encode(g, sizeof g, game);
  if (!box || !box[0])
    box = "ps2";
  if (!via || !via[0])
    via = "lan";
  return snprintf(out, cap, "/console.html?who=%s&game=%s&box=%s&via=%s", w, g,
                  box, via);
}

#ifndef _EE
static int http_get(const char *ip, int port, const char *path)
{
  int fd;
  struct sockaddr_in addr;
  char req[512], buf[256];
  ssize_t n;

  fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0)
    return 1;
  memset(&addr, 0, sizeof addr);
  addr.sin_family = AF_INET;
  addr.sin_port = htons((unsigned short)port);
  if (inet_pton(AF_INET, ip, &addr.sin_addr) != 1) {
    close(fd);
    return 1;
  }
  if (connect(fd, (struct sockaddr *)&addr, sizeof addr) != 0) {
    close(fd);
    return 1;
  }
  snprintf(req, sizeof req,
           "GET %s HTTP/1.0\r\nHost: %s\r\nConnection: close\r\n\r\n", path,
           ip);
  if (send(fd, req, strlen(req), 0) < 0) {
    close(fd);
    return 1;
  }
  while ((n = recv(fd, buf, sizeof buf, 0)) > 0)
    fwrite(buf, 1, (size_t)n, stdout);
  close(fd);
  return 0;
}

int main(int argc, char **argv)
{
  char path[256];
  const char *ip = argc > 1 ? argv[1] : "127.0.0.1";
  int port = argc > 2 ? atoi(argv[2]) : 24442;
  const char *who = argc > 3 ? argv[3] : "weix";
  const char *game = argc > 4 ? argv[4] : "homebrew";
  const char *box = "linux";

  if (argc > 1 && strcmp(argv[1], "--path") == 0) {
    who = argc > 2 ? argv[2] : "weix";
    game = argc > 3 ? argv[3] : "homebrew";
    yard_ping_path(path, sizeof path, who, game, box, "lan");
    puts(path);
    return 0;
  }
  if (!yard_ping_path(path, sizeof path, who, game, box, "lan"))
    return 1;
  fprintf(stderr, "GET %s:%d%s\n", ip, port, path);
  return http_get(ip, port, path);
}
#else
/* EE: copy ELF to mc0 / USB / HDD and run from uLaunchELF / OPL.
 * Wire ps2ip + tcpip.irx the same way ps2sdk samples/network/tcpip-dhcp does,
 * then call yard_ping_path + a GET. This file stays POSIX-first so `make host`
 * works without the EE toolchain. */
int main(void)
{
  char path[256];
  yard_ping_path(path, sizeof path, "ps2", "homebrew", "ps2", "lan");
  scr_printf("BlkSpace ping %s\ncopy to Pi :24442\n", path);
  SleepThread();
  return 0;
}
#endif
