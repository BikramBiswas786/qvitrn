# Desk-held test runs

These runs use keys the desk holds. Under the owner rule of 2026-11-08 they are enough to mark Stages 7, 9, and 10 **live**, with signer type **desk-held test key** stated on the board. They are not outside-wallet proof.

Agent user accounts (created 2026-11-08 Asia/Calcutta, funded by operator):

| Label | Account |
| --- | --- |
| agentUserA | `0.0.11360721` |
| agentUserB | `0.0.11360722` |
| agentUserC | `0.0.11360723` |

Private keys are only in an ignored box path (`/workspace/secrets/qvitrn-agent-keys.json`). They are not in the repo.

## Stage 7 relay (live `/api/relay`)

| Field | Value |
| --- | --- |
| Result | **pass** |
| From → To | `0.0.11360721` → `0.0.11360722` |
| Amount | 1 QVUSD |
| Tx | `0.0.11360721@1794099281.956120257` |
| Label | tested (desk-held key) |

## Paid job sequence 42 (live `/api/job`)

| Field | Value |
| --- | --- |
| Result | **pass** (payment on mirror) |
| Payer | `0.0.11360721` |
| Job hash | `a5283ace7b62165d3619916c7ec1a24c77a7ba078da075911edfbe45d4b66bae1e013499032f3dbf5b8d2ae10fb662a8` |
| Payment tx | `0.0.11360721@1794099282.639688355` |
| Mirror status | `paid: true` |
| Label | paid (desk-held key, test) |

## Stage 9 test cage (new 2-of-2; not cage `0.0.11357853`)

| Field | Value |
| --- | --- |
| Cage | `0.0.11360740` |
| Create tx | `0.0.10015230@1794099321.185450708` |
| Operator-only withdraw | **pass** (`INVALID_SIGNATURE`) |
| Schedule | `0.0.11360741` |
| ScheduleCreate tx | `0.0.10015230@1794099320.181967040` |
| Cosign via `/api/relay` scheduleSign | `0.0.11360721@1794099321.860318349` **SUCCESS** |
| Executed | `1794099328.917747635` |
| Label | tested (desk-held key) |
| Reserved untouched | cage `0.0.11357853`, schedule `0.0.11358624` |

## Stage 10 test vault (small bond; not `0.0.11354662`)

| Field | Value |
| --- | --- |
| Vault | `0.0.11360744` (2-of-3: operator + A + B) |
| Create tx | `0.0.10015230@1794099325.771798926` |
| Fund | 2 QVUSD — `0.0.10015230@1794099331.263541356` |
| Omitted leaf | `8c68c42650e517c126bb23dbf8356f015f301cb44a560c080ff14dca2862b90354d1e28d7ba69eadf7976ba245ce7ea9` (fault=true, not in kept set) |
| Operator-only move | **pass** (`INVALID_SIGNATURE`) |
| Cosigned move | `0.0.10015230@1794099329.352018264` **SUCCESS** (2 QVUSD → A) |
| Main vault `0.0.11354662` | still **10000** QVUSD |
| Label | tested (desk-held key) |

## Tescrow 2-of-3 demo (ML-DSA multi-sig aggregation)

| Field | Value |
| --- | --- |
| Result | **pass** |
| Policy id | `48c400c88985d4516f714e91b4ce0a15d8e4f0674558dd2a6f00c1bf9862a3a50ecdc9787590aa30a961686235e07078` |
| Cage | `0.0.11360763` (classical 2-of-2 operator + agentUserA) |
| Create tx | `0.0.10015230@1794099431.302277951` |
| Fund tx | `0.0.10015230@1794099431.252568659` |
| Approvals | alice + bob (2-of-3) |
| Approvals hash | `c219073b696bce5bc4522da9d56ddd54d3d1ed1898bdd0a311853f31d5028a1e82c500e125c9bddefd700dcb0f08b068` |
| Topic sequence | **43** |
| Topic tx | `0.0.10015230@1794099428.895082447` |
| Schedule | `0.0.11360765` |
| ScheduleCreate tx | `0.0.10015230@1794099429.416227329` |
| Cosign via `/api/relay` | `0.0.11360721@1794099434.417198940` **SUCCESS** |
| Schedule executed | yes |
| Honesty | multi-signature aggregation — **not** a true lattice threshold scheme |
| Label | tested (desk-held key) |

Stranger check: `node scripts/verify.mjs tescrow 43`


## Stage 1 external signer (topic via signer-service)

| Field | Value |
| --- | --- |
| Result | **pass** |
| Sequence | **44** |
| Tx | `0.0.10015230@1794101223.948088368` |
| Path | `scripts/signer-service.mjs` → `POST /submit-topic` |
| Label | live (desk-held external signer) |

## Stage 8 sim-vs-hw binding

| Field | Value |
| --- | --- |
| Result | **pass** |
| Binding | `public/papers/stage8-binding.json` |
| Sequence | **45** |
| Tx | `0.0.10015230@1794101225.417060211` |
| TVD | **0.05** |
| provesHardware | false |
| Label | live (simulator-vs-hardware comparison recorded) |
