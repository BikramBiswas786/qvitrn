// qvitrn-threshold-mldsa-go: Relayer-TSaaS helper for threshold ML-DSA-44/65/87
// Uses the Threshold-ML-DSA academic PoC (ePrint 2026/013) vendored CIRCL fork.
// Academic PoC — not production. Emits FIPS-204 signatures for noble verify.
package main

import (
	"crypto/rand"
	"crypto/sha512"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/cloudflare/circl/sign/thmldsa/thmldsa44"
	"github.com/cloudflare/circl/sign/thmldsa/thmldsa65"
	"github.com/cloudflare/circl/sign/thmldsa/thmldsa87"
)

func die(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	os.Exit(1)
}

func sha384Hex(parts ...[]byte) string {
	h := sha512.New384()
	for _, p := range parts {
		h.Write(p)
	}
	return hex.EncodeToString(h.Sum(nil))
}

type keygenOut struct {
	Scheme   string   `json:"scheme"`
	Paper    string   `json:"paper"`
	Level    int      `json:"level"`
	T        int      `json:"t"`
	N        int      `json:"n"`
	PkHex    string   `json:"pkHex"`
	ShareHex []string `json:"shareHex"`
	Honesty  string   `json:"honesty"`
}

type roundTranscripts struct {
	Round1Hash string `json:"round1Hash"`
	Round2Hash string `json:"round2Hash"`
	Round3Hash string `json:"round3Hash"`
	RoundsRoot string `json:"roundsRoot"`
}

type signOut struct {
	Scheme           string           `json:"scheme"`
	Paper            string           `json:"paper"`
	Level            int              `json:"level"`
	T                int              `json:"t"`
	N                int              `json:"n"`
	Active           []int            `json:"active"`
	PkHex            string           `json:"pkHex"`
	SignatureHex     string           `json:"signatureHex"`
	MessageHex       string           `json:"messageHex"`
	RoundTranscripts roundTranscripts `json:"roundTranscripts"`
	CrateVerify      bool             `json:"crateVerify"`
	Honesty          string           `json:"honesty"`
}

type signReq struct {
	Level      int      `json:"level"`
	PkHex      string   `json:"pkHex"`
	ShareHex   []string `json:"shareHex"`
	Active     []int    `json:"active"`
	MessageHex string   `json:"messageHex"`
	MaxRetries int      `json:"maxRetries"`
}

const honesty = "True threshold ML-DSA via Threshold-ML-DSA Go PoC (ePrint 2026/013 / Mithril line, CIRCL fork). Academic prototype, not production. FIPS-204 wire format. Desk relays digests only."

func binomial(n, k int) int {
	if k < 0 || k > n {
		return 0
	}
	if k > n-k {
		k = n - k
	}
	r := 1
	for i := 0; i < k; i++ {
		r = r * (n - i) / (i + 1)
	}
	return r
}

func privSize65(t, n int) int {
	// TRSize=64, L=5, K=6, PolyLeqEtaSize = (256*4)/8=128 for eta=4 doublebits=4
	sharesPerParty := binomial(n-1, t-1)
	polyLeqEta := (256 * 4) / 8
	L, K := 5, 6
	return 1 + 32 + 32 + 64 + (1+polyLeqEta*(L+K))*sharesPerParty
}

func privSize44(t, n int) int {
	sharesPerParty := binomial(n-1, t-1)
	polyLeqEta := (256 * 3) / 8 // eta=2 → DoubleEtaBits=3
	L, K := 4, 4
	return 1 + 32 + 32 + 64 + (1+polyLeqEta*(L+K))*sharesPerParty
}

func privSize87(t, n int) int {
	sharesPerParty := binomial(n-1, t-1)
	polyLeqEta := (256 * 3) / 8 // check params - eta=2 for 87?
	L, K := 7, 8
	return 1 + 32 + 32 + 64 + (1+polyLeqEta*(L+K))*sharesPerParty
}

func keygen(level, t, n int) {
	switch level {
	case 44:
		params, err := thmldsa44.GetThresholdParams(uint8(t), uint8(n))
		if err != nil {
			die(err.Error())
		}
		pk, sks, err := thmldsa44.GenerateThresholdKey(rand.Reader, params)
		if err != nil {
			die(err.Error())
		}
		shares := make([]string, len(sks))
		sz := privSize44(t, n)
		for i := range sks {
			buf := make([]byte, sz)
			sks[i].Pack(buf)
			shares[i] = hex.EncodeToString(buf)
		}
		emit(keygenOut{"threshold-ml-dsa-44", "ePrint 2026/013 Threshold-ML-DSA Go PoC", 44, t, n, hex.EncodeToString(pk.Bytes()), shares, honesty})
	case 65:
		params, err := thmldsa65.GetThresholdParams(uint8(t), uint8(n))
		if err != nil {
			die(err.Error())
		}
		pk, sks, err := thmldsa65.GenerateThresholdKey(rand.Reader, params)
		if err != nil {
			die(err.Error())
		}
		shares := make([]string, len(sks))
		sz := privSize65(t, n)
		for i := range sks {
			buf := make([]byte, sz)
			sks[i].Pack(buf)
			shares[i] = hex.EncodeToString(buf)
		}
		emit(keygenOut{"threshold-ml-dsa-65", "ePrint 2026/013 Threshold-ML-DSA Go PoC", 65, t, n, hex.EncodeToString(pk.Bytes()), shares, honesty})
	case 87:
		params, err := thmldsa87.GetThresholdParams(uint8(t), uint8(n))
		if err != nil {
			die(err.Error())
		}
		pk, sks, err := thmldsa87.GenerateThresholdKey(rand.Reader, params)
		if err != nil {
			die(err.Error())
		}
		shares := make([]string, len(sks))
		sz := privSize87(t, n)
		for i := range sks {
			buf := make([]byte, sz)
			sks[i].Pack(buf)
			shares[i] = hex.EncodeToString(buf)
		}
		emit(keygenOut{"threshold-ml-dsa-87", "ePrint 2026/013 Threshold-ML-DSA Go PoC", 87, t, n, hex.EncodeToString(pk.Bytes()), shares, honesty})
	default:
		die("level must be 44, 65, or 87")
	}
}

func emit(v any) {
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	_ = enc.Encode(v)
}

func mustHex(s string) []byte {
	b, err := hex.DecodeString(s)
	if err != nil {
		die("bad hex: " + err.Error())
	}
	return b
}

func activeMask(active []int) uint8 {
	var act uint8
	for _, id := range active {
		if id < 0 || id > 7 {
			die("active id out of range")
		}
		act |= 1 << uint(id)
	}
	return act
}

func signJSON() {
	raw, err := io.ReadAll(os.Stdin)
	if err != nil {
		die(err.Error())
	}
	var req signReq
	if err := json.Unmarshal(raw, &req); err != nil {
		die("sign json: " + err.Error())
	}
	if req.MaxRetries <= 0 {
		req.MaxRetries = 5000
	}
	if req.Level == 0 {
		req.Level = 65
	}
	msg := mustHex(req.MessageHex)
	ctx := []byte{}
	act := activeMask(req.Active)
	t := len(req.Active)
	n := len(req.ShareHex)

	switch req.Level {
	case 65:
		params, err := thmldsa65.GetThresholdParams(uint8(t), uint8(n))
		if err != nil {
			die(err.Error())
		}
		var pk thmldsa65.PublicKey
		pkBytes := mustHex(req.PkHex)
		if len(pkBytes) != thmldsa65.PublicKeySize {
			die(fmt.Sprintf("pk size %d != %d", len(pkBytes), thmldsa65.PublicKeySize))
		}
		var pkArr [thmldsa65.PublicKeySize]byte
		copy(pkArr[:], pkBytes)
		pk.Unpack(&pkArr)
		sks := make([]thmldsa65.PrivateKey, n)
		for i, h := range req.ShareHex {
			buf := mustHex(h)
			sks[i].Unpack(buf)
		}
		var sig [thmldsa65.SignatureSize]byte
		var last1, last2, last3 [][]byte
		ok := false
		for attempt := 0; attempt < req.MaxRetries; attempt++ {
			strd1s := make([]thmldsa65.StRound1, t)
			msgs1 := make([][]byte, t)
			for j, id := range req.Active {
				msgs1[j], strd1s[j], err = thmldsa65.Round1(&sks[id], params)
				if err != nil {
					die(err.Error())
				}
			}
			strd2s := make([]thmldsa65.StRound2, t)
			msgs2 := make([][]byte, t)
			for j, id := range req.Active {
				msgs2[j], strd2s[j], err = thmldsa65.Round2(&sks[id], act, msg, ctx, msgs1, &strd1s[j], params)
				if err != nil {
					die(err.Error())
				}
			}
			msgs3 := make([][]byte, t)
			for j, id := range req.Active {
				msgs3[j], err = thmldsa65.Round3(&sks[id], msgs2, &strd2s[j], params)
				if err != nil {
					die(err.Error())
				}
			}
			if thmldsa65.Combine(&pk, msg, ctx, msgs2, msgs3, sig[:], params) {
				ok = true
				last1, last2, last3 = msgs1, msgs2, msgs3
				break
			}
		}
		if !ok {
			die("combine failed after retries")
		}
		r1 := sha384Hex([]byte("q-vitrn/tthreshold-round1@1"), pk.Bytes(), []byte{act}, msg)
		for _, m := range last1 {
			r1 = sha384Hex([]byte(r1), m)
		}
		r2 := sha384Hex([]byte("q-vitrn/tthreshold-round2@1"), []byte(r1))
		for _, m := range last2 {
			r2 = sha384Hex([]byte(r2), m)
		}
		r3 := sha384Hex([]byte("q-vitrn/tthreshold-round3@1"), []byte(r2), sig[:])
		for _, m := range last3 {
			r3 = sha384Hex([]byte(r3), m)
		}
		root := sha384Hex([]byte(r1 + r2 + r3))
		emit(signOut{
			Scheme: "threshold-ml-dsa-65", Paper: "ePrint 2026/013 Threshold-ML-DSA Go PoC", Level: 65,
			T: t, N: n, Active: req.Active, PkHex: hex.EncodeToString(pk.Bytes()),
			SignatureHex: hex.EncodeToString(sig[:]), MessageHex: hex.EncodeToString(msg),
			RoundTranscripts: roundTranscripts{r1, r2, r3, root},
			CrateVerify:      thmldsa65.Verify(&pk, msg, ctx, sig[:]),
			Honesty:          honesty,
		})
	case 44:
		params, err := thmldsa44.GetThresholdParams(uint8(t), uint8(n))
		if err != nil {
			die(err.Error())
		}
		var pk thmldsa44.PublicKey
		pkBytes := mustHex(req.PkHex)
		var pkArr [thmldsa44.PublicKeySize]byte
		copy(pkArr[:], pkBytes)
		pk.Unpack(&pkArr)
		sks := make([]thmldsa44.PrivateKey, n)
		for i, h := range req.ShareHex {
			sks[i].Unpack(mustHex(h))
		}
		var sig [thmldsa44.SignatureSize]byte
		var last1, last2, last3 [][]byte
		ok := false
		for attempt := 0; attempt < req.MaxRetries; attempt++ {
			strd1s := make([]thmldsa44.StRound1, t)
			msgs1 := make([][]byte, t)
			for j, id := range req.Active {
				msgs1[j], strd1s[j], err = thmldsa44.Round1(&sks[id], params)
				if err != nil {
					die(err.Error())
				}
			}
			strd2s := make([]thmldsa44.StRound2, t)
			msgs2 := make([][]byte, t)
			for j, id := range req.Active {
				msgs2[j], strd2s[j], err = thmldsa44.Round2(&sks[id], act, msg, ctx, msgs1, &strd1s[j], params)
				if err != nil {
					die(err.Error())
				}
			}
			msgs3 := make([][]byte, t)
			for j, id := range req.Active {
				msgs3[j], err = thmldsa44.Round3(&sks[id], msgs2, &strd2s[j], params)
				if err != nil {
					die(err.Error())
				}
			}
			if thmldsa44.Combine(&pk, msg, ctx, msgs2, msgs3, sig[:], params) {
				ok = true
				last1, last2, last3 = msgs1, msgs2, msgs3
				break
			}
		}
		if !ok {
			die("combine failed after retries")
		}
		r1 := sha384Hex([]byte("q-vitrn/tthreshold-round1@1"), pk.Bytes(), []byte{act}, msg)
		for _, m := range last1 {
			r1 = sha384Hex([]byte(r1), m)
		}
		r2 := sha384Hex([]byte("q-vitrn/tthreshold-round2@1"), []byte(r1))
		for _, m := range last2 {
			r2 = sha384Hex([]byte(r2), m)
		}
		r3 := sha384Hex([]byte("q-vitrn/tthreshold-round3@1"), []byte(r2), sig[:])
		for _, m := range last3 {
			r3 = sha384Hex([]byte(r3), m)
		}
		root := sha384Hex([]byte(r1 + r2 + r3))
		emit(signOut{
			Scheme: "threshold-ml-dsa-44", Paper: "ePrint 2026/013 Threshold-ML-DSA Go PoC", Level: 44,
			T: t, N: n, Active: req.Active, PkHex: hex.EncodeToString(pk.Bytes()),
			SignatureHex: hex.EncodeToString(sig[:]), MessageHex: hex.EncodeToString(msg),
			RoundTranscripts: roundTranscripts{r1, r2, r3, root},
			CrateVerify:      thmldsa44.Verify(&pk, msg, ctx, sig[:]),
			Honesty:          honesty,
		})
	case 87:
		params, err := thmldsa87.GetThresholdParams(uint8(t), uint8(n))
		if err != nil {
			die(err.Error())
		}
		var pk thmldsa87.PublicKey
		pkBytes := mustHex(req.PkHex)
		var pkArr [thmldsa87.PublicKeySize]byte
		copy(pkArr[:], pkBytes)
		pk.Unpack(&pkArr)
		sks := make([]thmldsa87.PrivateKey, n)
		for i, h := range req.ShareHex {
			sks[i].Unpack(mustHex(h))
		}
		var sig [thmldsa87.SignatureSize]byte
		var last1, last2, last3 [][]byte
		ok := false
		for attempt := 0; attempt < req.MaxRetries; attempt++ {
			strd1s := make([]thmldsa87.StRound1, t)
			msgs1 := make([][]byte, t)
			for j, id := range req.Active {
				msgs1[j], strd1s[j], err = thmldsa87.Round1(&sks[id], params)
				if err != nil {
					die(err.Error())
				}
			}
			strd2s := make([]thmldsa87.StRound2, t)
			msgs2 := make([][]byte, t)
			for j, id := range req.Active {
				msgs2[j], strd2s[j], err = thmldsa87.Round2(&sks[id], act, msg, ctx, msgs1, &strd1s[j], params)
				if err != nil {
					die(err.Error())
				}
			}
			msgs3 := make([][]byte, t)
			for j, id := range req.Active {
				msgs3[j], err = thmldsa87.Round3(&sks[id], msgs2, &strd2s[j], params)
				if err != nil {
					die(err.Error())
				}
			}
			if thmldsa87.Combine(&pk, msg, ctx, msgs2, msgs3, sig[:], params) {
				ok = true
				last1, last2, last3 = msgs1, msgs2, msgs3
				break
			}
		}
		if !ok {
			die("combine failed after retries")
		}
		r1 := sha384Hex([]byte("q-vitrn/tthreshold-round1@1"), pk.Bytes(), []byte{act}, msg)
		for _, m := range last1 {
			r1 = sha384Hex([]byte(r1), m)
		}
		r2 := sha384Hex([]byte("q-vitrn/tthreshold-round2@1"), []byte(r1))
		for _, m := range last2 {
			r2 = sha384Hex([]byte(r2), m)
		}
		r3 := sha384Hex([]byte("q-vitrn/tthreshold-round3@1"), []byte(r2), sig[:])
		for _, m := range last3 {
			r3 = sha384Hex([]byte(r3), m)
		}
		root := sha384Hex([]byte(r1 + r2 + r3))
		emit(signOut{
			Scheme: "threshold-ml-dsa-87", Paper: "ePrint 2026/013 Threshold-ML-DSA Go PoC", Level: 87,
			T: t, N: n, Active: req.Active, PkHex: hex.EncodeToString(pk.Bytes()),
			SignatureHex: hex.EncodeToString(sig[:]), MessageHex: hex.EncodeToString(msg),
			RoundTranscripts: roundTranscripts{r1, r2, r3, root},
			CrateVerify:      thmldsa87.Verify(&pk, msg, ctx, sig[:]),
			Honesty:          honesty,
		})
	default:
		die("level must be 44, 65, or 87")
	}
}

func verifyCmd(level int, pkHex, msgHex, sigHex string) {
	msg := mustHex(msgHex)
	sig := mustHex(sigHex)
	pkb := mustHex(pkHex)
	ctx := []byte{}
	ok := false
	switch level {
	case 65:
		var pk thmldsa65.PublicKey
		var arr [thmldsa65.PublicKeySize]byte
		copy(arr[:], pkb)
		pk.Unpack(&arr)
		ok = thmldsa65.Verify(&pk, msg, ctx, sig)
	case 44:
		var pk thmldsa44.PublicKey
		var arr [thmldsa44.PublicKeySize]byte
		copy(arr[:], pkb)
		pk.Unpack(&arr)
		ok = thmldsa44.Verify(&pk, msg, ctx, sig)
	case 87:
		var pk thmldsa87.PublicKey
		var arr [thmldsa87.PublicKeySize]byte
		copy(arr[:], pkb)
		pk.Unpack(&arr)
		ok = thmldsa87.Verify(&pk, msg, ctx, sig)
	default:
		die("level must be 44, 65, or 87")
	}
	emit(map[string]any{"ok": ok, "level": level, "scheme": fmt.Sprintf("threshold-ml-dsa-%d", level)})
	if !ok {
		os.Exit(1)
	}
}

func usage() {
	die(`usage:
  qvitrn-threshold-mldsa-go keygen --level 65 --t 2 --n 3
  qvitrn-threshold-mldsa-go sign-json   # stdin JSON
  qvitrn-threshold-mldsa-go verify --level 65 --pk HEX --msg HEX --sig HEX`)
}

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

var _ = errors.New
