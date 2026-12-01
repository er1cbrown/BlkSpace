# POSIX ping for Pi, PS3 OtherOS, OG Xbox Linux, PS2 Linux.
# Same GET as src/lib/console-yard.ts yardPingPath(..., "linux").
CC ?= cc
CFLAGS ?= -std=c99 -Wall -Wextra -O2
SRC = ../ps2-yard-ping/main.c

.PHONY: host clean

host: yard-ping

yard-ping: $(SRC)
	$(CC) $(CFLAGS) -o $@ $(SRC)

clean:
	rm -f yard-ping
