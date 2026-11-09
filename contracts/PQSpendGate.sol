// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

interface IHTSGate {
    function associateToken(address account, address token) external returns (int64 responseCode);
    function transferToken(address token, address sender, address receiver, int64 amount) external returns (int64 responseCode);
}

interface IERC20View {
    function balanceOf(address account) external view returns (uint256);
}

/// QVUSD service credit for the Q-VITRN desk. Additive: it does not replace
/// ServicePass, LatticeCage or any earlier contract, and it never mints.
///
/// The contract holds QVUSD. Each user has a credit balance and a bound
/// keccak256 of an ML-DSA-65 public key. A service payment is one `spend`
/// call from the desk that moves credit from the user to the treasury.
/// The user can always `withdraw` their own unspent credit.
///
/// What the chain enforces: credit can never exceed the QVUSD the contract
/// actually holds; a spend needs a bound key hash, the next nonce, an unused
/// authorization hash, the per-spend cap, the per-day cap and enough credit.
///
/// What the chain does NOT enforce: the EVM cannot verify ML-DSA-65. The desk
/// verifies the lattice signature off-chain before it calls `spend`; the
/// signature hash is in the event so anyone can re-check it against the
/// receipt anchored on HCS. Withdraw is a classical ECDSA call. Hedera still
/// moves the token with classical keys.
contract PQSpendGate {
    address constant HTS = address(0x167);
    int64 constant SUCCESS = 22;
    int64 constant ALREADY = 194;

    address public immutable desk;
    address public immutable token;
    address public immutable treasury;
    uint256 public immutable maxPerSpend;
    uint256 public immutable maxPerDay;

    uint256 public totalCredit;
    mapping(address => uint256) public creditOf;
    mapping(address => bytes32) public pqKeyOf;
    mapping(address => uint64) public nonceOf;
    mapping(address => uint256) public dayOf;
    mapping(address => uint256) public spentToday;
    mapping(bytes32 => bool) public usedAuth;

    event Bound(address indexed user, bytes32 pkHash, bool byDesk);
    event Credited(address indexed user, uint256 amount);
    event Spent(address indexed user, uint256 amount, bytes32 indexed service, bytes32 authHash, uint64 nonce);
    event Withdrawn(address indexed user, uint256 amount);

    constructor(address token_, address treasury_, uint256 maxPerSpend_, uint256 maxPerDay_) {
        require(maxPerSpend_ > 0 && maxPerDay_ >= maxPerSpend_, "caps");
        desk = msg.sender;
        token = token_;
        treasury = treasury_;
        maxPerSpend = maxPerSpend_;
        maxPerDay = maxPerDay_;
    }

    function associate() external returns (int64 code) {
        code = IHTSGate(HTS).associateToken(address(this), token);
        require(code == SUCCESS || code == ALREADY, "assoc");
    }

    /// The user binds (or re-binds) their own lattice key hash.
    function bindKey(bytes32 pkHash) external {
        require(pkHash != bytes32(0), "key");
        pqKeyOf[msg.sender] = pkHash;
        emit Bound(msg.sender, pkHash, false);
    }

    /// The desk binds a key only for an address that has none, after it checked
    /// an ECDSA signature from that address over the key hash.
    function deskBind(address user, bytes32 pkHash) public {
        require(msg.sender == desk, "desk");
        require(pkHash != bytes32(0), "key");
        require(pqKeyOf[user] == bytes32(0), "bound");
        pqKeyOf[user] = pkHash;
        emit Bound(user, pkHash, true);
    }

    /// Credit is backed 1:1 by QVUSD the contract already holds.
    function credit(address user, uint256 amount) public {
        require(msg.sender == desk, "desk");
        require(amount > 0, "amount");
        require(totalCredit + amount <= IERC20View(token).balanceOf(address(this)), "backing");
        totalCredit += amount;
        creditOf[user] += amount;
        emit Credited(user, amount);
    }

    /// Onboarding in one call: bind the key (if none) and add starter credit.
    function onboard(address user, bytes32 pkHash, uint256 amount) external {
        if (pqKeyOf[user] == bytes32(0)) deskBind(user, pkHash);
        else require(pqKeyOf[user] == pkHash, "bound");
        credit(user, amount);
    }

    function spend(address user, uint256 amount, bytes32 service, bytes32 authHash, uint64 nonce)
        external
        returns (int64 code)
    {
        require(msg.sender == desk, "desk");
        require(pqKeyOf[user] != bytes32(0), "unbound");
        require(amount > 0 && amount <= maxPerSpend, "cap");
        require(nonce == nonceOf[user] + 1, "nonce");
        require(authHash != bytes32(0) && !usedAuth[authHash], "replay");
        require(creditOf[user] >= amount, "credit");
        uint256 today = block.timestamp / 1 days;
        if (dayOf[user] != today) {
            dayOf[user] = today;
            spentToday[user] = 0;
        }
        require(spentToday[user] + amount <= maxPerDay, "day");
        nonceOf[user] = nonce;
        usedAuth[authHash] = true;
        spentToday[user] += amount;
        creditOf[user] -= amount;
        totalCredit -= amount;
        code = IHTSGate(HTS).transferToken(token, address(this), treasury, int64(uint64(amount)));
        require(code == SUCCESS, "hts");
        emit Spent(user, amount, service, authHash, nonce);
    }

    /// Escape hatch: a user can always take back unspent credit.
    function withdraw(uint256 amount) external returns (int64 code) {
        require(amount > 0 && creditOf[msg.sender] >= amount, "credit");
        creditOf[msg.sender] -= amount;
        totalCredit -= amount;
        code = IHTSGate(HTS).transferToken(token, address(this), msg.sender, int64(uint64(amount)));
        require(code == SUCCESS, "hts");
        emit Withdrawn(msg.sender, amount);
    }
}
