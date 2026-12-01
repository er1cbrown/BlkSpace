# Host ping always. ELF needs docker ps2dev/ps2dev (ps2sdk).
CC ?= cc
CFLAGS ?= -std=c99 -Wall -Wextra -O2

.PHONY: host elf clean

host: yard-ping

yard-ping: main.c
	$(CC) $(CFLAGS) -o $@ main.c

# docker run --rm -v "$$PWD":/src -w /src ps2dev/ps2dev make elf
elf:
	ee-gcc -D_EE -O2 -G0 -Wall -o yard-ping.o -c main.c
	ee-gcc -T$(PS2SDK)/ee/startup/linkfile -o yard-ping.elf yard-ping.o -ldebug -lc -lkernel

clean:
	rm -f yard-ping yard-ping.o yard-ping.elf
