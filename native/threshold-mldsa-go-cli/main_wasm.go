//go:build js && wasm

package main

import (
	"bytes"
	"fmt"
	"strings"
	"syscall/js"
)

type dieErr string

// qvThreshold(cmd, payload) -> JSON string, or {"error": "..."}.
// cmd "keygen": payload "level,t,n". cmd "sign-json": payload is the sign request JSON.
func call(cmd, payload string) (res string) {
	var buf bytes.Buffer
	out = &buf
	defer func() {
		if r := recover(); r != nil {
			res = fmt.Sprintf(`{"error":%q}`, fmt.Sprint(r))
		}
	}()
	dieFn = func(msg string) { panic(dieErr(msg)) }
	switch cmd {
	case "keygen":
		level, t, n := 65, 2, 3
		fmt.Sscanf(payload, "%d,%d,%d", &level, &t, &n)
		keygen(level, t, n)
	case "sign-json":
		in = strings.NewReader(payload)
		signJSON()
	default:
		return `{"error":"unknown command"}`
	}
	return buf.String()
}

func main() {
	js.Global().Set("qvThreshold", js.FuncOf(func(this js.Value, args []js.Value) any {
		if len(args) < 2 {
			return `{"error":"need cmd and payload"}`
		}
		return call(args[0].String(), args[1].String())
	}))
	select {}
}
