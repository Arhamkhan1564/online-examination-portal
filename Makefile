CC = gcc
CFLAGS = -O3 -Wall -Wextra -std=c11 -fopenmp
THREADS ?= 4
.PHONY: all bench test verify clean
all: exam/parallel/grade
exam/parallel/grade: exam/parallel/grade.c
	$(CC) $(CFLAGS) $< -o $@
bench: all
	mkdir -p logs
	./exam/parallel/grade --bench $(THREADS) 200 > logs/timing.txt
	./exam/parallel/grade --bench $(THREADS) 200000 >> logs/timing.txt
	cat logs/timing.txt
test: all
	node --test exam/parallel/grade.test.mjs
verify: all
	node exam/verify.mjs
clean:
	rm -f exam/parallel/grade
