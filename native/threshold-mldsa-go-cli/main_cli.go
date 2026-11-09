//go:build !(js && wasm)

package main

import (
	"fmt"
	"os"
)

func main() {
	args := os.Args[1:]
	if len(args) == 0 {
		usage()
	}
	switch args[0] {
	case "keygen":
		level, t, n := 65, 2, 3
		for i := 1; i < len(args); i++ {
			switch args[i] {
			case "--level":
				i++
				fmt.Sscanf(args[i], "%d", &level)
			case "--t":
				i++
				fmt.Sscanf(args[i], "%d", &t)
			case "--n":
				i++
				fmt.Sscanf(args[i], "%d", &n)
			default:
				die("unknown " + args[i])
			}
		}
		keygen(level, t, n)
	case "sign-json":
		signJSON()
	case "verify":
		level := 65
		var pk, msg, sig string
		for i := 1; i < len(args); i++ {
			switch args[i] {
			case "--level":
				i++
				fmt.Sscanf(args[i], "%d", &level)
			case "--pk":
				i++
				pk = args[i]
			case "--msg":
				i++
				msg = args[i]
			case "--sig":
				i++
				sig = args[i]
			default:
				die("unknown " + args[i])
			}
		}
		if pk == "" || msg == "" || sig == "" {
			die("need --pk --msg --sig")
		}
		verifyCmd(level, pk, msg, sig)
	default:
		usage()
	}
}

