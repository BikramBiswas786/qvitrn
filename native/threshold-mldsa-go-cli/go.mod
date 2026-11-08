module github.com/BikramBiswas786/qvitrn/native/threshold-mldsa-go-cli

go 1.22.0

require github.com/cloudflare/circl v0.0.0

require golang.org/x/sys v0.10.0 // indirect

replace github.com/cloudflare/circl => ../vendor/circl-thmldsa
