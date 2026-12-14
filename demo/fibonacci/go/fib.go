// Prints fib(n) for a whole number n from 0 to 90, as described in ../README.md.
package main

import (
	"fmt"
	"os"
	"strconv"
)

func fail() {
	fmt.Fprintln(os.Stderr, "usage: run.sh <n>, where n is a whole number from 0 to 90")
	os.Exit(1)
}

func main() {
	if len(os.Args) != 2 || os.Args[1] == "" {
		fail()
	}
	arg := os.Args[1]
	for _, c := range arg {
		if c < '0' || c > '9' {
			fail()
		}
	}
	n, err := strconv.Atoi(arg)
	if err != nil || n < 0 || n > 90 {
		fail()
	}
	var a, b uint64 = 0, 1
	for i := 0; i < n; i++ {
		a, b = b, a+b
	}
	fmt.Println(a)
}
