#!/usr/bin/env python3
"""Build the guidebook and the whitepaper. No private keys."""

from curriculum import chapters as extra_chapters
from reportlab.lib.enums import TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    ListFlowable,
    ListItem,
)

PAGE = A4


def esc(text: str) -> str:
    return text.replace("&", "&#38;").replace("<", "&#60;").replace(">", "&#62;")


def styles():
    base = ParagraphStyle(
        "body",
        fontName="Times-Roman",
        fontSize=11,
        leading=15,
        alignment=TA_JUSTIFY,
        spaceAfter=8,
    )
    return {
        "h1": ParagraphStyle(
            "h1",
            fontName="Times-Bold",
            fontSize=16,
            leading=20,
            spaceBefore=12,
            spaceAfter=8,
        ),
        "h2": ParagraphStyle(
            "h2",
            fontName="Times-Bold",
            fontSize=13,
            leading=16,
            spaceBefore=10,
            spaceAfter=6,
        ),
        "body": base,
        "li": ParagraphStyle(
            "li",
            parent=base,
            leftIndent=0,
            spaceAfter=3,
        ),
        "cover": ParagraphStyle(
            "cover",
            fontName="Times-Bold",
            fontSize=22,
            leading=26,
            spaceAfter=10,
        ),
        "sub": ParagraphStyle(
            "sub",
            fontName="Times-Italic",
            fontSize=12,
            leading=16,
            spaceAfter=8,
        ),
    }


def draw_footer(canvas, doc, label):
    canvas.saveState()
    canvas.setFont("Times-Roman", 8)
    canvas.drawString(18 * mm, 10 * mm, label)
    canvas.drawRightString(PAGE[0] - 18 * mm, 10 * mm, str(doc.page))
    canvas.restoreState()


def render(path, footer, blocks):
    s = styles()
    doc = SimpleDocTemplate(
        path,
        pagesize=PAGE,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=footer,
    )
    story = []
    bullets = []

    def flush():
        nonlocal bullets
        if not bullets:
            return
        story.append(
            ListFlowable(
                [ListItem(Paragraph(esc(item), s["li"])) for item in bullets],
                bulletType="bullet",
                start="•",
                leftIndent=12,
                bulletFontName="Times-Roman",
                bulletFontSize=11,
                spaceAfter=8,
            )
        )
        bullets = []

    for kind, text in blocks:
        if kind == "li":
            bullets.append(text)
            continue
        flush()
        if kind == "break":
            story.append(PageBreak())
        elif kind == "cover":
            story.append(Paragraph(esc(text), s["cover"]))
        elif kind == "sub":
            story.append(Paragraph(esc(text), s["sub"]))
        elif kind == "h1":
            story.append(Paragraph(esc(text), s["h1"]))
        elif kind == "h2":
            story.append(Paragraph(esc(text), s["h2"]))
        elif kind == "gap":
            story.append(Spacer(1, 8))
        else:
            story.append(Paragraph(esc(text), s["body"]))
    flush()
    doc.build(story, onFirstPage=lambda c, d: draw_footer(c, d, footer), onLaterPages=lambda c, d: draw_footer(c, d, footer))


def guidebook():
    b = []
    a = b.append
    a(("cover", "Q-VITRN guidebook"))
    a(("sub", "How to use the whole test desk, and why the public log is there. Testnet only. November 2026."))
    a(("p", "This book is for a person who can open a website and follow steps. It is also for a student who wants the idea before the mathematics. The whitepaper is the longer scientific companion. This guidebook stays with the screens."))
    a(("p", "The site is https://qvitrn.vercel.app. The same application is also at https://qvitrn-desk.vercel.app. HashPack has marked the first address as a malicious dApp. That mark is inside the wallet, not a switch on this site. If the wallet blocks the first address, use the second, or skip the wallet button and paste a testnet account id. Never paste a private key or a recovery phrase into the page, a form, or a chat."))

    a(("h1", "1. The idea in one sitting"))
    a(("p", "A seal here means a public line that says: this exact text, agreed by this public key, was recorded in this order. The text itself is not stored on the ledger. A short fingerprint of the text is stored. The fingerprint is a SHA-384 hash. Change one letter and the fingerprint changes. Anyone can recompute it."))
    a(("p", "The agreement is a signature. Ordinary signatures on the internet, and on Hedera accounts today, use mathematics that a large quantum computer is expected to break. The signature checked by this desk is ML-DSA-65. NIST standardized it. It is large: the signature is 3,309 bytes and the public key is 1,952 bytes. A Hedera topic message is only 1,024 bytes, so the desk checks the large signature off the ledger and writes the short fingerprint onto the topic."))
    a(("p", "The topic is 0.0.11345042 on Hedera Testnet. Think of it as a notebook that many computers keep. The operator can add a line by paying a fee. The operator cannot edit line 37 into a different line. That is the property a website database does not have."))
    a(("p", "Why a blockchain is used at all: so a stranger can check the line without asking the desk to be honest about its own history. The desk can still lie about a job it claims to have run. The log proves what was written, not that every sentence in it was true. The pages say this in plain text. provesHardware is false. qrng is false. QVUSD is not a dollar."))

    a(("h1", "2. Words you will see"))
    a(("li", "Account id. A Hedera name such as 0.0.11353312. It is not a private key."))
    a(("li", "0x address. The 40-character form of an ECDSA account. The desk can look it up on the mirror and turn it back into 0.0.something."))
    a(("li", "Operator. Account 0.0.10015230. It pays the topic fee. A transaction id that starts with this account is the fee payer, not automatically the user."))
    a(("li", "Payee. The account the message names as yours. Sequence 37 names 0.0.11353312 even though the fee payer is the operator."))
    a(("li", "Topic. The public log, 0.0.11345042."))
    a(("li", "Sequence. The line number in that log. Sequence 37 is one line."))
    a(("li", "QVUSD. Test token 0.0.11345194. Decimals are 0. One token is one micro-USD inside this desk's own arithmetic. It does not redeem for a bank dollar."))
    a(("li", "Mirror. A public website that reads the ledger, testnet.mirrornode.hedera.com. HashScan is the human view."))
    a(("li", "Live. A stage whose important fact is on the ledger and can be re-read."))
    a(("li", "Partial. A stage that runs, but a second key is still on this desk, or a measurement is not what a slogan would claim."))

    a(("h1", "3. Before you test"))
    a(("p", "Use a desktop browser. Have a Hedera testnet account. The Hedera developer portal can create one and show an account id. That account is not inside HashPack until you import it there. Creating an ECDSA account inside HashPack creates a new id. It will not automatically be the portal account."))
    a(("p", "If you want a token balance to change, open Tokens in the wallet and associate 0.0.11345194. Until that association exists, a token transfer to the account fails. An HBAR balance is not a QVUSD balance. Account 0.0.11353312 has held 1000 test HBAR and no QVUSD."))
    a(("p", "The operator stops spending when its own balance would fall through the last 5 HBAR. Your 1000 HBAR does not pay the file-create fee. A 4 kilobyte signature file needs a fee cap above 5 HBAR. The cap on the desk is 20 HBAR, paid by the operator."))

    a(("h1", "4. The left sidebar"))
    a(("p", "On a wide screen the sidebar is always there. On a phone, press Papers at the top left. The top group opens the guidebook, the whitepaper, and the spreadsheet copy of the ledger. The roadmap is not in this list. The lower group is the desk itself."))
    a(("li", "Desk, the home page. Status, a stamp form, and the receipt."))
    a(("li", "Stamp. One document, a lattice key, and a payer signature when the job is paid."))
    a(("li", "Batch. Several lines, one hash."))
    a(("li", "Rollup. Many fingerprints folded into one root."))
    a(("li", "Stages. The ten-part status, live or partial."))
    a(("li", "Fault. The omitted-leaf check."))
    a(("li", "Check. Paste text and see if its hash is already on the topic. This is free and writes nothing."))
    a(("li", "Consume. Mark a seal as used."))
    a(("li", "Offer. What is actually for sale, and what is not."))
    a(("li", "Readiness. Whether the public topic, the signature check, the free check, and the operator reserve are in place."))

    a(("h1", "5. Desk, the home page"))
    a(("p", "The home page is the working counter. It shows the operator, the topic, the token, and the wallet bar. Connect HashPack or MetaMask, or type an account id such as 0.0.11353312 and press Use account. The page asks the mirror. If the account exists, it shows the HBAR balance and the QVUSD balance."))
    a(("p", "HashPack's pairing screen only lists ECDSA accounts already inside the extension. If the list is empty, the extension does not contain one. Menu, add account, create new, advanced, ECDSA. Do not send the new private key to anyone. If HashPack says the site is malicious, that is its blacklist of the address you opened."))
    a(("p", "A tool on the desk quotes a small fee in micro-USD. A paid stamp asks the connected ECDSA key to sign a short sentence of the form q-vitrn/transfer@1, then the account, the amount, and a nonce. The lattice key signs the job. Those are different keys on purpose. The lattice key is not a Hedera account key."))
    a(("p", "When the receipt says Anchored, read both lines. The sequence is the log line. The transaction id is who paid the network. If the settlement says no token was minted, your QVUSD balance will not change. That is the current rule. The route will not mint."))

    a(("h1", "6. Stamp"))
    a(("p", "Open Stamp. Type a title and a document. The hash appears as you type. Cut a fresh lattice key in the page if the button is there. The secret key stays in the browser for that session. It is not the operator key."))
    a(("p", "Set the payee to the account you connected. Any testnet account is allowed. The old five-account list is gone. If the gross amount is above zero, the payee must sign the payment sentence. If that signature is missing, the desk refuses the stamp."))
    a(("p", "Press Stamp on testnet. A success writes a public file for the large signature and a topic message for the short record. Then open HashScan on the sequence. You should see your account in the payee field and the operator as the payer of the transaction. Sequence 37 is the pattern."))
    a(("p", "What failure looks like. Not allowlisted is an old error and should not return after the current deploy. INSUFFICIENT_TX_FEE means the fee cap was too low for the file, not that your 1000 HBAR was empty. operator_unset means the server has no operator key. A broken lattice signature is rejected before any fee is spent."))

    a(("h1", "7. Batch"))
    a(("p", "Batch takes several lines and hashes them as one list under the label q-vitrn/batch@1. Use it when a folder of names, or a list of readings, should share one seal. One changed line changes the hash. Check can recompute the same batch hash if you paste the same lines."))
    a(("p", "Test: write three short lines, stamp or note the hash, change one line, and confirm the hash moves. Paste the original lines into Check. A match means those lines were the preimage someone wrote down. It does not mean the lines were true."))

    a(("h1", "8. Rollup"))
    a(("p", "A rollup here is a Merkle tree of SHA-384 leaves. Many fingerprints become one root. A proof is the short list of sibling hashes that lets a stranger recompute the root from one leaf. Stage 2 is live because roots of this shape are on the topic, including sequence 16."))
    a(("p", "Open Rollup. Submit a small set if the page allows it. Then open Check or the verify route with one leaf and the siblings. If the recomputed root matches the topic, that leaf was in the set that was anchored. If a leaf was left out, the fault page is the place that fact is named."))

    a(("h1", "9. Stages"))
    a(("p", "Stages is the honest board. Four rows are live: rollup, the IBM notary, lattice identity, and the drand beacon. Six rows are partial: gateway, auction, relay, sandbox, escrow, and fault. Read the detail line, not only the word. The detail names a transaction or a reason."))
    a(("p", "Do not treat partial as a broken page. The functions run. They are partial because a second human key is not yet outside this desk, or because two measurements must not be called the same result. The whitepaper explains each limit."))

    a(("h1", "10. Fault"))
    a(("p", "Fault shows an omitted leaf. Sequence 34 names a full SHA-384 leaf that is not inside a named root. The bond account 0.0.11354662 still holds 10000 QVUSD. The desk will not move that bond by itself. A slash needs a second signer who has checked the mirror. Until that signature exists, stage 10 stays partial."))
    a(("p", "Test: open the topic on HashScan, read sequence 34, and compare the leaf and the root with the page. You are checking the desk's sentence against the public log. You are not being asked to trust a screenshot."))

    a(("h1", "11. Check"))
    a(("p", "Check is the page a counterparty uses. Paste the document, or paste a 96-character SHA-384. Optionally type a sequence. The page reads the mirror. It does not send a transaction and it does not see a signature. A hit means that digest was written. It does not mean a quantum computer ran, and it does not mean the document was true."))
    a(("p", "Test with a sentence you just stamped. You should see the sequence. Change one character and the hit should disappear. If Check says the mirror did not answer, wait and try again. That is a read failure, not a lost seal."))

    a(("h1", "12. Consume"))
    a(("p", "Consume writes a second record that points at an earlier sequence and says that seal has been used. The second record is itself a hash of the sequence number and the original digest. A later Check can see the spent mark. This stops a courtesy workflow from treating one seal as unused forever. It does not delete the original line. Nothing in the topic is deleted."))
    a(("p", "Test only on a seal you created. Note the original sequence, consume it, then Check both the original text and the spent mark. Both can be present. Presence of the spent mark is the signal, not absence of the original."))

    a(("h1", "13. Offer, Readiness, and the other pages"))
    a(("p", "Offer says what a buyer would be paying for and what they would not be paying for. Read it before you describe the desk to someone else. If a sentence on Offer is more cautious than a sentence in a chat, believe Offer."))
    a(("p", "Readiness lists four conditions: the topic is open, the lattice signature is checked before submit, Check is free, and the operator reserve holds. A red row is a reason not to call the desk finished."))
    a(("p", "Why and Method are the short essays. Field says who is not served. Books is the same public record in a quieter layout. Timeline follows an account. Card is a key card, not a login. Build is for a caller who wants the shape of a request. Starstream records what was learned from that design and what was not copied. Path is a numerical sketch of fees, not a forecast of revenue. Services lists jobs the desk can describe. None of these pages move tokens by themselves."))

    a(("h1", "14. A full test, from a blank browser"))
    a(("li", "Open the site. Press Papers if the sidebar is hidden. Confirm Guidebook and Whitepaper open, and that Roadmap is not listed."))
    a(("li", "Return to Desk. Paste your testnet account id. Press Use account. Confirm the HBAR figure matches HashScan."))
    a(("li", "Open Stamp. Type a sentence only you know. Set the payee to your account. Sign if the amount is not zero. Submit."))
    a(("li", "Read the sequence. Open HashScan. Confirm the message payee is your account and the transaction payer is 0.0.10015230."))
    a(("li", "Open Check in a private window. Paste the same sentence. Confirm the sequence. Change one letter. Confirm there is no hit."))
    a(("li", "Open Stages. Confirm 2, 3, 4, and 5 say live, and that 1, 6, 7, 8, 9, and 10 say partial."))
    a(("li", "Open the IBM notary note. Confirm the counts 53, 45, and 2, and that provesHardware is false."))

    a(("h1", "15. What not to do"))
    a(("p", "Do not paste a seed phrase to make a stage look live. A stage becomes live only when a signature on the mirror comes from a key the desk has never held. A pasted key fails that test even if the transaction succeeds."))
    a(("p", "Do not describe the desk as a quantum computer, a dollar, or the only post-quantum project. Do not expect HashPack to show a portal account that was never imported. Do not expect a stamp to increase your QVUSD balance while the route says it does not mint."))
    a(("p", "The spreadsheet under Papers is a copy of the public record for reading. The mirror is the source. If they disagree, believe the mirror."))
    return b


def whitepaper():
    b = []
    a = b.append

    def chapter(title, *paras):
        a(("h1", title))
        for para in paras:
            if isinstance(para, tuple):
                a(para)
            else:
                a(("p", para))

    a(("cover", "Q-VITRN"))
    a(("sub", "A public-log desk for lattice signatures, short commitments, and testnet settlement. A teaching paper for students and developers. Testnet record through sequence 37. November 2026."))
    a(("p", "This paper explains the desk that is running, not a brochure for a desk that might exist. Every strong word is tied to a public object: a topic sequence, a transaction id, a file, or a refusal. Where the evidence stops, the sentence stops."))

    chapter(
        "1. How to read this paper",
        "A student can read Chapters 2 through 8 without writing code. They explain the public log, the hash, the signature, and why the signature is not the thing written on the ledger. A developer can then read the protocols, the byte sizes, and the routes. A reviewer should start with Chapter 18, which lists what is not claimed.",
        "The companion guidebook is the screen manual. This paper is the reason those screens exist. Neither document is a prospectus. QVUSD does not redeem for a bank dollar. The operator account is a testnet account.",
        "Notation. A hash is written as a lowercase hex string. SHA-384 digests are 48 bytes, 96 hex characters. Account ids are shard.realm.num, here always 0.0.n. Transaction ids look like 0.0.10015230@1794076022.513734714. The @ splits the payer from the transaction's valid-start time. It does not mean the payer is the application user.",
    )

    chapter(
        "2. The problem, without a product name",
        "People already need a way to say that a file, a measurement, or a job result was fixed at a moment, and that a named key agreed. They solve it badly in four ordinary ways.",
        "They keep the file on a private server. The server can change the file and the log together. A later reader cannot tell.",
        "They hash the file and email the hash. The hash is the right fingerprint, but the email is not a log that strangers can re-read in order.",
        "They use a PDF signature or an e-sign vendor. The signature is usually RSA or ECDSA. Those schemes are what a cryptographically relevant quantum computer attacks through Shor's algorithm. The signature also lives in a vendor's database.",
        "They put a classical signature directly into a chain. That gives the public order. It still relies on the classical key. Hedera's own account keys are classical today. The network has discussed post-quantum account keys for a later date, around the finalization of the relevant NIST process. Until an account can be a lattice key, an application that wants a lattice agreement has to check that agreement somewhere else and put a small commitment on the ledger.",
        "That last sentence is the design. It is not a claim that no one else has made a commitment. It is the constraint this desk is built around.",
    )

    chapter(
        "3. What a public log gives you, and what it does not",
        "A consensus log gives three properties that a private database does not give a stranger. The line has an order. The line is widely copied. Changing an old line is not a quiet edit. Hedera Consensus Service provides that log. The desk's topic was opened by transaction 0.0.10015230@1793995913.874353809. Messages are numbered. Sequence 37 is later than sequence 29. That order is the product.",
        "The log does not understand the sentence. If the desk writes that a chip returned the counts 53, 45, and 2, the log preserves that sentence. It does not rerun the chip. This is why the notary page keeps provesHardware false even after a real IBM job. The job id dbnipo0ou4as73b4ll9g completed on the backend ibm_fez. The counts are in the binding file. A copied count list would look the same on the topic. Honesty is the label, not a louder adjective.",
        "The log also does not hide the line. Do not write a secret into a topic message. The desk writes hashes, ids, and counts. The document you stamp stays in your browser except for its hash. The large signature is in a public file because a verifier must be able to see it. Do not sign a secret you cannot stand to publish.",
    )

    chapter(
        "4. Hash functions, taught from the stamp button",
        "A cryptographic hash takes any bytes and returns a fixed-size fingerprint. The same bytes always return the same fingerprint. Finding other bytes with the same fingerprint is not feasible for SHA-384. Changing any bit changes the fingerprint in a way you cannot steer.",
        "SHA-384 is the hash used for commitments on this desk. It is SHA-512 with different initial values and the output cut to 384 bits. The output is 48 bytes. In hex, 96 characters. Check rejects a digest that is not 96 lowercase hex characters when you paste one.",
        "Why 384 bits rather than 256. The design goal is a fingerprint that remains comfortable even if a later attacker has a quantum computer running Grover's algorithm, which square-roots the cost of a brute-force search. A 256-bit hash offers 128 bits against Grover. A 384-bit hash offers 192. This is not a proof that SHA-384 is eternal. It is the reason the desk did not stop at SHA-256.",
        "The stamp page hashes the document in the browser. The server sees the hash inside a signed message, not a second copy it is free to replace, because the lattice signature covers the canonical bytes. If the server changes the document, the signature fails. If you change the document later, Check fails. Both failures are the system working.",
        "A hash is not an identity. Two people can hash the same public poem. The signature is what binds a key. The topic is what binds a time and an order. You need all three.",
    )

    chapter(
        "5. Signatures, classical and lattice",
        "A signature scheme gives a secret key and a public key. The secret key produces a tag on a message. The public key checks the tag. The check does not reveal the secret. ECDSA over secp256k1 is the classical scheme behind the operator account and behind MetaMask. Ed25519 is another classical scheme. Account 0.0.10012977 is Ed25519. HashPack's connect screen on this application asks for ECDSA, so an Ed25519 account will not appear in that list.",
        "Shor's algorithm, run on a large quantum computer, recovers an ECDSA or RSA secret from enough public information. Nobody has that computer today. The planning assumption in this paper is that a public log should not be designed as if that computer will never exist. The signature that must still verify in that future is the one this desk checks: ML-DSA-65, the module-lattice signature in FIPS 204, at NIST level 3.",
        "The sizes are part of the protocol, not a footnote. The seed is 32 bytes. The public key is 1,952 bytes. The secret key is 4,032 bytes. The signature is 3,309 bytes. The desk rejects a secret key on the identity path. The server is not a place for it. A verifier needs the public key and the signature.",
        "Lattice signatures are large because the mathematics is a noisy linear relation over a module, not a short elliptic-curve point. You do not need the module theory to use the desk. You do need the sizes, because they explain the next chapter.",
    )

    chapter(
        "6. Why the signature is not the topic message",
        "A standard Hedera Consensus Service message carries 1,024 bytes before it must be chunked. Chunking is legal and more expensive. Putting a 3,309-byte signature, a 1,952-byte public key, and a document into the topic on every stamp would turn a small public line into a large bill and a large log. The desk does the other thing. It verifies ML-DSA-65 off the ledger. It packs the message, the public key, and the signature into a public file. It writes a short JSON commitment to the topic. The commitment includes hashes, not the signature bytes.",
        "A stranger who trusts the topic alone learns that the desk said the signature verified. A stranger who wants to check fetches the file and runs the verification. The route /api/verify and the Check page exist so that second step is not a private favor. Sequence 29 is the pattern for a binding file: the topic holds the SHA-384 of public/papers/stage3-binding.json, and the file holds the job id, the backend, the shot count, the counts, and the finish time.",
        "This is the same shape used by other systems that anchor a heavy proof and keep the bytes off the hot log. It is not evidence that this repository is those systems. The topic id is the evidence of what this desk wrote.",
    )

    chapter(
        "7. Hedera, as much as the desk uses",
        "An account is a ledger object with a balance, a key, and optional token associations. The operator is 0.0.10015230, an ECDSA account. The user's example account 0.0.11353312 is also ECDSA, with mirror public key 0226b499975bf1ca1b6ccac413dd602c14cf041f13a904dc81d53e12c3d5f88a28. That public key is not the same as any key this paper's authors stored for the older desk accounts. That is why it was the right kind of external account. It still had no QVUSD association, so a token could not land.",
        "A topic is an append-only log. TopicMessageSubmitTransaction adds a message. The receipt carries a sequence number. The mirror serves the message, base64-encoded, at /api/v1/topics/0.0.11345042/messages/{sequence}.",
        "A token is a separate object. QVUSD was created by 0.0.10015230@1793996653.226916223. Supply and admin keys were later set to a 2-of-2 list of the operator and 0.0.10729772. A mint signed by the operator alone returned INVALID_SIGNATURE. That failure is the evidence for the lock. The stamp route does not mint even after a good payer signature. Sequence 37 says the payee signature matched and then records that no token was minted.",
        "A file is a byte store. FileCreate of 4,096 bytes now costs more than a 5 HBAR max fee on testnet. Transaction 0.0.10015230@1794075617.942942844 failed with INSUFFICIENT_TX_FEE at a 5 HBAR cap. A later 4,096-byte create with a 20 HBAR cap succeeded and was deleted. The user's HBAR balance is irrelevant to that fee. The operator pays it. The operator balance after sequence 37 was about 873 HBAR.",
        "A threshold key is a list of keys and a number. Two of two means both must sign. One signature returns INVALID_SIGNATURE. Account 0.0.11356894 was such a list. The operator-only withdrawal failed. Both keys later signed, only because the second secret had been typed into a chat. The account was then emptied. That episode is why a pasted phrase does not count as an outside signer.",
    )

    chapter(
        "8. The commitment JSON",
        "A topic message from a stamp is JSON. Sequence 37 begins with the version q-vitrn/anchor@1 and the algorithm ML-DSA-65. It carries intent, sig, and pk as hashes, not as the raw lattice bytes. It carries k and n for a threshold of signers, here 1 of 1. It carries gross, fee, and net in micro-USD using the desk's own rate. For that stamp the gross was 100000, the fee 1500, and the net 98500. The fee is 150 basis points, 1.5 percent. None of those numbers moved a token.",
        "The payee field is the connected account. The tool and circ fields name the job, here bell_pair and bell. The file field is the Hedera file id that holds the packed material, 0.0.11357240 for sequence 37. A verifier who wants the signature fetches that file, checks the magic header q-vitrn/material@1, and splits out the message, the 1,952-byte public key, and the 3,309-byte signature.",
        "Canonical bytes matter. The signature is over a fixed encoding, not over whichever JSON spacing a programmer liked that day. If you rebuild the message with different key order or different whitespace, verification fails. That failure is correct. The code's canonical form is the definition.",
    )

    chapter(
        "9. Merkle roots",
        "A Merkle tree hashes leaves, then hashes pairs, until one root remains. This desk hashes with SHA-384 and sorts each pair so the proof does not depend on an undocumented left-right convention. Sequence 16 is one anchored root. Proofs for a posted set are stored beside it.",
        "The point of the root is compression. A topic message can commit to a thousand leaves by committing to 48 bytes. A prover later shows one leaf and the sibling path. The checker rebuilds the root. If it matches, the leaf was in the committed set. If it does not, the leaf was not in that set, or the path is wrong.",
        "Sorting pairs prevents a prover from claiming a leaf is present by swapping sides. It also means the proof does not reveal an order the tree did not promise. Students should implement the fold once on three short strings and compare the root with the desk. If the roots differ, the sort or the delimiter differs. Do not tweak the checker until it passes. Find which rule you dropped.",
    )

    chapter(
        "10. The ten stages as a protocol, not a slogan",
        "Stage 1 is the gateway. It rate-limits, it binds a signing key to one payee, and it requires an ECDSA personal signature before a paid job is even anchored. The message signed is the four lines q-vitrn/transfer@1, the account, the gross, and the nonce. Recovery uses secp256k1 and checks the mirror's account key. Sequence 31 is a real 1 QVUSD transfer signed by 0.0.10729772. The route still does not mint. The operator private key is still an environment variable. A cloud KMS that signs SHA-256 cannot authorize a Hedera transaction, because the transaction id is a SHA-384 digest. Stage 1 stays partial until the operator key is not on the server.",
        "Stage 2 is the rollup. It is live. The tree check succeeds, and roots are on the topic.",
        "Stage 3 is the notary. Job dbnhnloqtr0c73ad3vdg failed with IBM error 1517 because the circuit was not transpiled to the backend. Job dbnipo0ou4as73b4ll9g completed on ibm_fez, 100 shots, counts 53 on 00, 45 on 11, and 2 on 10. Sequence 28 hashes only the counts. Sequence 29 hashes the binding file. Total variation distance from an ideal Bell state, which would be 50 and 50 on 00 and 11, is 0.05. That distance is ordinary sampling noise at 100 shots. Bit 0 is the rightmost character in the count key. The orientation 10 versus 01 was not checked. provesHardware remains false.",
        "Stage 4 is identity. Sequence 18 binds an asset id to a verified ML-DSA-65 public key and a hash of that key. The signature bytes are not the topic message. A 4,032-byte secret is refused.",
        "Stage 5 is the beacon. Sequence 30 is drand round 6621327 from the League of Entropy HTTP API. The desk hashes a canonical file of that pulse. qrng is false. The BLS signature string matches the API. It is not verified in this repository against the chain's group public key. Sequence 19 remains the older local seed, labeled as such.",
        "Stage 6 is a batch auction with commit and reveal. A missing reveal does not confiscate tokens. ledgerSubmit stays false in that case. Sequence 36 moved 1 QVUSD from 0.0.11132244, but the recovery phrase for that account was then given to the desk. The signer is no longer outside. The stage stays partial.",
        "Stage 7 builds a token transfer, freezes it, and accepts a signature from the sender. Sequence 33 was signed by 0.0.10721162, whose key is on the desk. The operator did not sign that transfer. The stage stays partial until a sender the desk cannot sign for does it.",
        "Stage 8 shows two Bell measurements. The local simulator at sequence 22 is 500000 parts per million on 00 and on 11. The hardware counts are the ones in stage 3. They are not the same tape. No credential is issued. The stage cannot be made live by editing one tape to match the other.",
        "Stage 9 is escrow. An older escrow was paid by keys on the desk. The later account 0.0.11356894 held 1 HBAR under a 2-of-2 with 0.0.11132244. Operator-only withdrawal returned INVALID_SIGNATURE. Both keys then signed release 0.0.10015230@1794074795.596441006 because the phrase had been supplied. The stage stays partial.",
        "Stage 10 names an omitted leaf at sequence 34. The leaf 3855f9c2cbc7fa92e4ec18529b0d05b3416704ba602488636331a031925199704ccdcbb1a94800adca31ca16e07ca33e is not in root 50a40e77880012bea04317f82e7181978e99e8f9ffbdccdb12a9d7cb130df18a233335a09196729e99bf310a380c2659. Vault 0.0.11354662 holds 10000 QVUSD. This desk will not slash itself. A contract that pays on any mismatch would be a bug, not a referee.",
    )

    chapter(
        "11. The Bell state, for a student who has not used a qubit",
        "A classical bit is 0 or 1. A qubit is a state that yields 0 or 1 when measured, with probabilities fixed by the state. Two qubits can be in a state where the results are correlated. The Bell state used here is the one that, in the ideal case and in the usual encoding, returns 00 half the time and 11 half the time, and never 01 or 10.",
        "One hundred ideal shots would be about 50 and 50. The hardware returned 53, 45, and 2. The two shots on 10 are the interesting ones. They are small. They are also why a person must not round the result to a perfect Bell state and then hash the rounded story. The desk hashed the counts it decoded.",
        "Total variation distance between the ideal distribution (0.5, 0, 0, 0.5) and the empirical distribution (0.53, 0.02, 0, 0.45), taking the reported keys 00, 10, and 11, is half the L1 distance: half of 0.03 + 0.02 + 0 + 0.05 = 0.05. The same arithmetic is what the stage text calls 0.05. A student should recompute it before trusting the sentence.",
        "The local simulator's 500000 parts per million is a different experiment with a different shot count. Putting the two numbers in one sentence and calling them a match would be false. The sandbox exists to keep them apart.",
    )

    chapter(
        "12. Randomness that a third party can fetch",
        "A local random number is not a public beacon. Anyone can claim they sampled it fairly. A beacon is useful when many people can fetch the same pulse after it is published, and when nobody in the protocol could have chosen it alone.",
        "drand is a threshold network. Round 6621327 has a public randomness field and a BLS signature from the league. The desk stores a canonical JSON file and anchors its SHA-384 at sequence 30. A checker downloads https://api.drand.sh/public/6621327 and rebuilds the file. If the hash matches the topic, the desk anchored that pulse and not a private seed.",
        "What is not done. The BLS signature is compared as a string to the API. It is not checked against the drand group public key inside this repository. A reviewer who needs that check should add it and not pretend it is already there. The flag qrng is false because the pulse is not a quantum random generator.",
    )

    chapter(
        "13. Money, carefully",
        "The desk's fee language is micro-USD. A basis point is one ten-thousandth. 150 basis points is 1.5 percent. On a gross of 100000 micro-USD the fee is 1500 and the net is 98500. Those integers are in the topic message. They are not a bank transfer.",
        "Minting is locked. The token supply key is 2-of-2. The stamp path does not call mint. A payer signature authorizes the desk to anchor, not to create tokens. If a future version transfers tokens, the transfer must be signed by the account that loses the tokens. The operator must not be a silent source of new balance.",
        "Association is a separate user action. An account can hold HBAR and still be unable to hold QVUSD. The wallet must associate the token id. The desk cannot associate it for an account whose key it does not have.",
        "The operator reserve is 5 HBAR. Below that, the desk refuses to submit. This is a self-preservation rule against an open endpoint that would otherwise spend the account down to dust. It is not a guarantee about token economics.",
    )

    chapter(
        "14. Wallets, and the blacklist",
        "The page can take an account id, a 0x address, a MetaMask personal_sign, or a HashPack request. The private key never needs to reach the server for a stamp. personal_sign covers the payment sentence. The lattice signature covers the job. The operator signature covers the topic fee.",
        "HashPack shows two independent errors on https://qvitrn.vercel.app. It says the dApp is blacklisted as malicious. It also says only ECDSA accounts can connect, and then finds none. The first is HashPack's list. This repository cannot delete it. The second means the extension's own account list has no ECDSA key. A portal account is not in the extension until it is imported. Import is something the holder does inside the wallet. Sending the key to a developer defeats the test.",
        "A second host, https://qvitrn-desk.vercel.app, serves the same deployment so a tester can see whether the blacklist is the exact host. If HashPack blocks that host too, the block is still theirs.",
    )

    chapter(
        "15. Threats the design actually answers",
        "A later edit of a private database. Answered by the topic, for the bytes that were actually written.",
        "A forged classical signature in a distant future. Answered only for the lattice signature that was checked. Not answered for the operator's ECDSA key, which still pays fees.",
        "A stamp that names a victim as payee. Answered, for a paid job, by requiring that payee's ECDSA signature over the account, the gross, and the nonce. Unpaid jobs still name a payee. They do not move tokens.",
        "Replaying one authorization. Answered by the nonce and by rejecting a repeated intent hash.",
        "One lattice key collecting fees for many payees. Answered by binding the key to the first payee seen in the recent topic window.",
        "An open endpoint draining the operator. Answered only partly, by the 5 HBAR reserve and the hourly caps. A determined caller can still spend fees down toward that reserve. That is a cost of a public stamp button.",
        "A copied hardware result. Not answered. provesHardware is false on purpose.",
        "A desk that omits a leaf from a root and also holds the bond keys. Not answered by an automatic slash. Answered only by a public mismatch and a second signer. Sequence 34 is the public mismatch.",
    )

    chapter(
        "16. Threats the design does not answer",
        "A malicious operator can write a false sentence. The log will keep the false sentence faithfully. Verifiers must recompute what can be recomputed and distrust what cannot.",
        "A user who pastes a seed phrase has no outside signer left. The mathematics of the signature can be perfect and the independence claim is still false.",
        "HashPack's blacklist can stop a wallet flow. It does not stop the mirror, and it does not stop the account-id box.",
        "A quantum computer that breaks SHA-384 would break the commitments. This paper does not claim a hash is immune to every future attack. It claims a 384-bit hash is the commitment in use, and that Grover's algorithm was the reason not to choose a shorter one.",
        "Front-running is reduced by commit-reveal and not eliminated. A reveal still lands in an order the adversary can see.",
    )

    chapter(
        "17. What a developer implements, and what they must not stub",
        "The browser builds canonical bytes, hashes them, and can sign. The server verifies ML-DSA-65, enforces the payer signature on a paid job, writes the file, and submits the topic message. The mirror is the read path. Check never needs the operator key.",
        "Do not replace verification with a boolean the client sends. Do not accept a secret key. Do not set provesHardware true because an HTTP call returned 200. Do not set qrng true because a beacon is unpredictable. Do not mark a stage live because a key you were sent produced a receipt.",
        "Routes a caller meets include the stamp and batch pages, Check, Consume, the rollup page, /api/qpu for the recorded IBM status, /api/verify for a Merkle check, /api/relay for an unsigned transfer followed by a signed submit, and /api/auction for the commit-reveal desk. The relay refuses the operator as the sender. Submit checks that the signed bytes are still the two-sided transfer that was prepared.",
        "The file format q-vitrn/material@1 is a magic string, a 16-bit message length, the message, the public key, and the signature. Chunks written to Hedera files are 4,096 bytes. A verifier who stops at the first chunk will fail. Read the whole file.",
    )

    chapter(
        "18. What this paper refuses to say",
        "This is not a quantum computer you can rent from the home page. One circuit ran on ibm_fez. The local page can also simulate a Bell pair. Those are labeled separately.",
        "This is not the first post-quantum signature near a ledger. Other projects anchor heavy proofs and keep large bytes off the hot path. The defensible sentence is narrower: this repository, on this testnet topic, verifies ML-DSA-65 off ledger and anchors SHA-384, and the sequences above are the record.",
        "This is not SEALCOIN and not Rubric. Those names have been used in conversation as comparisons. They are not this deployment.",
        "This is not a 10-of-10 live system. Four stages are live. Six are partial. The partial stages have named transactions and named reasons. A guidebook that flips the labels is worse than a short one.",
        "This is not a dollar. Token 0.0.11345194 is a testnet token with 0 decimals.",
    )

    chapter(
        "19. A verification lab",
        "Lab 1. Fetch sequence 37 from the mirror. Base64-decode the message. Confirm payee 0.0.11353312, file 0.0.11357240, and gross 100000. Confirm the transaction payer is 0.0.10015230. Write one sentence on what each fact proves.",
        "Lab 2. Recompute the Bell total variation in Chapter 11. Do not look at the 0.05 until you have the fraction.",
        "Lab 3. Fetch drand round 6621327. Compare the randomness field to public/papers/stage5-beacon.json. Hash the canonical file the repository hashes, not a pretty-printed copy.",
        "Lab 4. Build a three-leaf SHA-384 tree with sorted pairs. Compare a root you publish with the desk's rollup on the same leaves.",
        "Lab 5. Create an ECDSA account in a wallet. Send only the account id to a reviewer. Associate the token. Have the reviewer send 1 QVUSD in, from an account they control. Send 1 QVUSD back yourself. The transaction id of the return must start with your account. If the reviewer could have signed it, the lab fails.",
        "Lab 6. Read sequence 34. Recompute whether the printed leaf sits in the printed root given an empty proof. An empty proof only matches if the leaf is the root. It is not. That is the omission.",
    )

    chapter(
        "20. Constants a reviewer should pin",
        "Operator 0.0.10015230. Topic 0.0.11345042. Token 0.0.11345194. Topic open 0.0.10015230@1793995913.874353809. Token create 0.0.10015230@1793996653.226916223. Bond vault 0.0.11354662 holding 10000 QVUSD. IBM job dbnipo0ou4as73b4ll9g on ibm_fez. drand round 6621327. User example 0.0.11353312. Signature bytes 3309. Public key bytes 1952. Secret key bytes 4032. Topic chunk 1024. File chunk 4096. Fee 150 basis points. Operator reserve 5 HBAR. File-create cap 20 HBAR.",
        "If a later commit changes one of these, the paper is stale in that line and the mirror is not. Prefer the mirror, then update the paper. Do not update the mirror to match the paper.",
    )

    chapter(
        "21. A longer tour of each screen, for the developer who skipped the guidebook",
        "The home desk loads server status, then renders the wallet bar and a job form. The wallet bar writes the account id into session storage after the mirror resolves it. It does not write a key. HashPack is an extension request. MetaMask is an extension request. The typed id is a mirror lookup.",
        "Stamp holds the document, the lattice key pair, the payer signature, and the nonce. New nonce is how a user escapes a replay refusal. The downloadable packet after success is a convenience. It is not the seal. The seal is the topic message.",
        "Batch joins lines with the domain separator q-vitrn/batch@1 so a one-line batch cannot be confused with a raw document hash of the same characters.",
        "Rollup asks for leaves and shows the root and a proof. The proof is only meaningful against a root that was anchored.",
        "Stages calls the same status function the tests call. The words on the page are the words in src/lib/qvitrn/stages.ts. If the page and the file disagree, the deployed commit is old.",
        "Fault runs the local judge against an omitted leaf and shows the public sequence that recorded one. The judge returning fault true does not move tokens. The output field slash is false.",
        "Check hashes in the browser, then asks the server to read the mirror. A batch of more than one line is retried under the batch domain separator. A spent mark is a second lookup of the consume canonical string.",
        "Consume builds a job whose payload is the hash of the consume canonical form. It then follows the same anchor path as any other job. The original sequence remains.",
        "Offer, Readiness, Why, Method, Field, Books, Timeline, Card, Build, Services, Path, and Starstream are explanations. They are in the application so a tester does not have to trust a separate marketing site. Path's numbers are arithmetic on the fee, not a prediction that a million dollars arrives.",
    )

    chapter(
        "22. Related ideas, without borrowing their names as ours",
        "OpenTimestamps and similar calendars taught the industry to hash a file and anchor the hash. This desk adds a lattice signer and a payee field. It does not replace a calendar for users who only need a hash.",
        "WalletConnect and HashPack's own pairing are how a Hedera account usually meets a site. This desk can use that path. It also has a typed account id because the pairing path is currently blocked on one host and empty when the extension has no ECDSA account.",
        "Starstream, a coroutine and UTXO virtual machine explored by Paima and the Nightstream work, is interesting because it treats effects and private local steps as language features. This desk did not implement that virtual machine. The Starstream page says what was learned: keep private computation off the public log, and do not pretend a local fold is a proof system you did not run. Copying the name would not copy the proofs.",
        "FHE and TFHE are real tools for computing on ciphertext. They are not wired here. A matcher that says it compared prices under encryption, and then runs a cleartext sort, would be a false matcher. Stage 6 is commit-reveal, which is weaker and honest.",
        "A referee contract that slashes a bond is a reasonable later design if the bond is held by the contract, the root is committed to the contract, and the proof is checked in the contract. A contract that sends tokens to the caller whenever two hashes differ is not that design. It was refused.",
    )

    chapter(
        "23. Glossary",
        "Anchor. A topic message that commits to bytes kept elsewhere.",
        "Association. A token-account link the holder must sign before the account can hold that token.",
        "Basis point. One hundredth of a percent. 100 basis points is 1 percent.",
        "Beacon. A public pulse many parties can fetch. Here, drand.",
        "Binding file. The JSON whose hash is the topic message, so the fields inside are fixed.",
        "Canonical. The one byte encoding that signatures and hashes use.",
        "Commitment. A hash published before the preimage, or instead of the preimage.",
        "Consensus. The network's agreement on the order of messages. Not agreement that the text was true.",
        "Decimals. QVUSD uses 0. The integer in the wallet is the integer in the message.",
        "Digest. The hash output.",
        "ECDSA. The classical signature on secp256k1.",
        "Ed25519. A different classical signature. Not accepted by the ECDSA-only pairing screen.",
        "FIPS 204. The NIST standard for ML-DSA.",
        "Grover. The quantum search that square-roots brute force.",
        "HCS. Hedera Consensus Service, the topic log.",
        "HTS. Hedera Token Service, the token log.",
        "Lattice. The mathematical setting of ML-DSA. The user sees sizes and a verify function.",
        "Mirror. A read-only API in front of the ledger.",
        "ML-DSA-65. The parameter set used here.",
        "Nonce. A single-use string inside the payment sentence.",
        "Operator. The account that pays topic and file fees.",
        "Partial. Running, with a named limit.",
        "Payee. The account named in the message.",
        "Payer. The account in the transaction id, who pays the fee.",
        "provesHardware. A flag. It is false.",
        "qrng. A flag. It is false.",
        "Root. The final Merkle hash.",
        "Sequence. The topic line number.",
        "Shor. The quantum algorithm that breaks RSA and ECDSA.",
        "Threshold. How many keys in a list must sign.",
        "Topic. The log id 0.0.11345042.",
        "TVD. Total variation distance between two distributions.",
    )

    # Teaching expansions. Each block is a self-contained lesson so the paper
    # can be read by a class over a term. The facts stay inside the record above.
    lessons = [
        (
            "The library notebook",
            "Suppose a clinic writes a one-line summary of a day's meter readings into a notebook at the city library. The clinic keeps the full readings. The notebook holds the fingerprint and the date. A regulator who was not in the room can still see that the fingerprint was filed on Tuesday and not edited on Friday. That is the topic. The clinic can still have written a false summary. The regulator can recompute the fingerprint from the readings if the clinic hands them over. The regulator cannot recompute a sentence that was never a function of the readings. Hardware counts are in the second group unless the regulator can fetch the provider's own record, which is what the binding file plus the IBM job id are for. They are a pointer, not a proof the pointer cannot be forged by someone who controls both the file and the topic.",
        ),
        (
            "Why order matters",
            "Two stamps of the same file at two times are different facts. A database row with an updated_at column can be changed, including the column. A sequence number on a consensus log is assigned by the network. Sequence 29 before sequence 37 is not a claim in the JSON. It is the log. Applications that sort by a timestamp inside the JSON are sorting the writer's clock. Applications that sort by sequence are sorting the network. This desk shows both, and the sequence is the one to cite.",
        ),
        (
            "The fee payer is a footman",
            "In a paper registry, the clerk who carries the book to the shelf is not the author. Hedera puts the clerk's name on the transaction because the clerk pays. Beginners see 0.0.10015230 and think their login failed. Sequence 37 is the counterexample to teach. Decode the message. The payee is the author. The transaction id is the clerk. The receipt text on the site, after the label change, says this in the page so the next beginner does not have to read this chapter first.",
        ),
        (
            "Sizes, memorized",
            "Memorize four numbers. 1024 is the ordinary topic chunk. 3309 is the signature. 1952 is the public key. 384 is the hash in bits, which is 48 bytes, which is 96 hex characters. Almost every architectural choice in the desk is one of those numbers bumping into another. If a design proposal ignores them, it is not a design for this log.",
        ),
        (
            "What Grover changes, and what it does not",
            "Grover's algorithm does not break a hash the way Shor's algorithm breaks RSA. It speeds search. A birthday collision on a 384-bit hash is already a search among 192-bit possibilities in the classical world. Grover does not turn that into a weekend. The practical advice is still: do not invent a smaller hash to save a few topic bytes. The desk already left the raw signature off the topic. The remaining fingerprint is the wrong place to get clever.",
        ),
        (
            "What Shor changes",
            "Shor's algorithm factors and computes discrete logs. ECDSA on secp256k1 is a discrete-log system. A Hedera account key of that type is in scope. ML-DSA is not a discrete-log system. It is a module-lattice system whose security is argued from learning-with-errors problems. Those arguments can be wrong, and parameter sets can be revised, but they are not broken by Shor's algorithm as stated. The desk therefore uses ML-DSA for the agreement that is supposed to outlive classical account keys, and it still uses ECDSA to pay the fee, because the network requires it. Both sentences belong in any honest diagram.",
        ),
        (
            "A bad KMS",
            "Engineers reach for a cloud key service because environment variables leak. The reach fails if the service signs the wrong hash. Hedera transaction signatures are over a SHA-384 digest of the transaction body. A KMS operation advertised as ECDSA with SHA-256 produces a signature the network will reject. Stage 1 stays partial for that reason, not because nobody has heard of KMS. A future signer has to be measured against SHA-384, secp256k1, and the ability to sign without exporting the key. Anything else is a writeup, not a migration.",
        ),
        (
            "Replay, in one nonce",
            "A signature over a payment sentence without a nonce can be submitted twice. The second submission would be a second anchor of the same authorization. The desk includes a nonce and refuses an intent hash it has already seen in the recent window. The window is not the whole history of the universe. It is the recent topic page the server reads. A reviewer who wants a stronger replay rule should say so and extend the window, not assume the current window is infinite.",
        ),
        (
            "The hourly caps",
            "The server counts recent messages. There is a cap per hour on the topic, a cap per payee, and a cap per lattice key. They exist so a public button cannot fill the log as fast as a script can loop. They are not a substitute for a fee market. They are a desk policy. When the cap trips, the error is a refusal, not a lost signature. The user can wait.",
        ),
        (
            "Association, the step people skip",
            "Hedera tokens are opt-in. An account that has never associated QVUSD cannot receive it. The transfer fails on the network, not in the form. The guidebook says to open Tokens and add 0.0.11345194. This chapter repeats it because every new tester misses it once. HBAR arriving in the account proves the account works. It does not prove the token works.",
        ),
        (
            "The 2-of-2 supply key",
            "A single supply key means the operator can mint. A 2-of-2 key means the operator cannot mint alone. The failed mint is the demonstration. It is also a trap: the second key is still known to the same desk, so the lock is real against a single signature and unreal against the desk as a whole. The paper does not call that decentralization. It calls it a lock that has been shown to reject one key.",
        ),
        (
            "Empty proof",
            "A Merkle proof with no siblings claims the leaf is the root. Sequence 34's leaf is not the root. The proof is empty in the demonstration because the leaf was never folded in. A student who adds a fake sibling to force a match has built a different tree. The judge is supposed to fail. Failure is the finding.",
        ),
        (
            "Why the bond did not move",
            "Automatic punishment is attractive and easy to get wrong. If any two hashes that differ pay the caller, an attacker manufactures a difference and drains the vault. The vault therefore stays still until a second signer who is not the desk agrees to move it. That is slower. It does not slash the innocent. Stage 10 is partial because that second signer has not appeared, not because the mismatch is secret.",
        ),
        (
            "ibm_fez is a place, not a badge",
            "ibm_fez is a backend name on IBM's cloud. A job id that IBM marks completed is a record from that API. The desk stores the id, the backend, the shots, and the counts. A reader can ask IBM, if they have access, whether that job existed. A reader without access can still check that the topic's hash matches the published binding file. Neither check is a physical audit of a dilution refrigerator. The flag stays false so a screenshot cannot be promoted.",
        ),
        (
            "Bit order",
            "Quantum result keys are strings of bits. Libraries disagree about which character is bit 0. This desk documents that bit 0 is the rightmost character in the decoded counts, because that is how the Qiskit decode was done. A checker who reverses the string will invent a different distribution and then argue with sequence 29. Read the note before reversing anything.",
        ),
        (
            "The local simulator",
            "A simulator is a program. It is allowed to be on the page so a student can see a Bell pair without an account at IBM. It is not allowed to be described as the hardware run. Sequence 22 is the program. Sequence 29 is the device. The sandbox page exists because people will otherwise paste the pretty one into a report.",
        ),
        (
            "Commit, then reveal",
            "An auction that takes clear bids in arrival order rewards the person who sees the other bids. A commit-reveal auction takes hashes first and the bids second. A bid that does not match its hash is discarded. A bid that never arrives cannot be punished by this desk's current code: ledgerSubmit is false, and no token is taken. That is a gap if you wanted a deposit. It is also a refusal to pretend a deposit exists. The stage stays partial for the signer reason first and this reason second.",
        ),
        (
            "Frozen bytes",
            "A Hedera transaction can be frozen, which fixes the body, and then signed by someone else. The relay returns those bytes. The signer signs. The relay submits. If the relay could edit the bytes after the signature, the signature would fail or the check on the two account ids would fail. The check is there because a frozen body is still bytes a server could try to swap. Submit re-reads the transfer list.",
        ),
        (
            "Session storage is not a login",
            "The browser remembers the account id in session storage so a refresh does not clear the bar. That id is not a session secret. Anyone who can type the id can make the bar display it. The display is a convenience. Authority starts when a signature arrives. A tester who thinks the bar is a login will be confused when a second browser can type the same id. Good. The id is public.",
        ),
        (
            "What the spreadsheet is for",
            "The ledger spreadsheet is a copy for people who live in spreadsheets. It will drift. The mirror will not, except for its own delay of a few seconds. If a class assignment says to cite a sequence, cite the mirror URL, not a cell. The cell is a hint toward the URL.",
        ),
        (
            "Writing for a non-technical reader",
            "The README and the guidebook use the library notebook because the mathematics is real and the fear is that the words will be used to sell a quantum computer. A non-technical reader can understand a notebook, a fingerprint, and a clerk. They can also understand a false sentence kept faithfully. That last idea is the one to teach. Public logs do not create truth. They create a record that is expensive to rewrite. Applications that need truth need a checkable function from evidence to sentence. Hashes, signatures, Merkle proofs, and published counts are checkable. Adjectives are not.",
        ),
        (
            "A one-week student plan",
            "Day 1, read Chapters 2 through 4 and stamp a sentence. Day 2, recompute the hash by changing one character. Day 3, decode sequence 37. Day 4, build a three-leaf tree. Day 5, read the Bell chapter and recompute the distance. Day 6, fetch the drand round. Day 7, write a page on what the desk does not prove, using Chapter 16 and nothing else. A student who can do the seven days can review the repository. A student who can only repeat the cover line cannot.",
        ),
        (
            "A one-week developer plan",
            "Day 1, run Check against a known sequence with the operator key unset, and confirm it still works. Day 2, submit a stamp on testnet with a fresh lattice key and read the file id. Day 3, fetch the file and verify the signature in a small script. Day 4, break the canonical JSON on purpose and watch verification fail. Day 5, call the relay prepare path and inspect the unsigned bytes. Day 6, read stages.ts and delete any sentence you cannot point at in the mirror. Day 7, try to mark a stage live and fail the attempt, then write down the missing signature.",
        ),
        (
            "Review checklist",
            "Pin the commit. Pin the topic. Read sequences 29, 30, 31, 34, and 37. Confirm the four live stages and the six partial stages match stages.ts. Confirm the stamp route does not mint. Confirm the supply key story cites INVALID_SIGNATURE rather than a promise. Confirm provesHardware and qrng are false in the code, not only in this paper. Confirm no private key is in the tree. Confirm the roadmap is not offered as a current paper. If any item fails, the paper and the deploy have drifted, and the deploy is the subject.",
        ),
    ]
    for i, (title, body) in enumerate(lessons, start=24):
        chapter(f"{i}. {title}", body)

    chapter(
        "48. Closing",
        "Q-VITRN is a testnet desk that checks a large lattice signature, stores it where a verifier can fetch it, and writes a short SHA-384 commitment into Hedera topic 0.0.11345042. Four stages of that desk are live. Six are partial for reasons this paper names. The latest user-visible stamp, sequence 37, names payee 0.0.11353312 and was paid for by operator 0.0.10015230. No token was minted. The hardware counts are 53, 45, and 2. The beacon is drand round 6621327. The bond has not moved.",
        "A reader who remembers only one distinction should remember this. The log preserves what was written. It does not promote a written sentence into a physical fact. The desk is useful where that distinction is the one a student, a developer, or a counterparty needed.",
    )
    b.extend(extra_chapters())
    return b


def main():
    render("/workspace/public/papers/guidebook.pdf", "Q-VITRN guidebook", guidebook())
    render("/workspace/public/papers/whitepaper.pdf", "Q-VITRN whitepaper", whitepaper())
    print("wrote guidebook and whitepaper")


if __name__ == "__main__":
    main()
