// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

interface IHTSGate2 {
    function associateToken(address account, address token) external returns (int64 responseCode);
    function transferToken(address token, address sender, address receiver, int64 amount) external returns (int64 responseCode);
}

interface IERC20View2 {
    function balanceOf(address account) external view returns (uint256);
}

/// PQSpendGate v2: QVUSD service credit for the Q-VITRN desk, without a single operator.
/// Additive: PQSpendGate v1 (0.0.11380194) stays readable and every user can still withdraw there.
///
/// Changes from v1:
/// - several desk addresses (the operator and a backup desk); 2 of 3 guardians add or remove one;
/// - spend income stays in this contract as unallocated backing (it is not sent to the operator);
///   desks can only move that spare to the fixed treasury (PQFaucet2); guardians (2 of 3) can sweep it;
/// - every credit carries a ref that can be used once (starter credit, refunds), checked on chain;
/// - a one-way migration window imports v1 users (key hash, credit, nonce), each once;
/// - any guardian can pause desk actions; `withdraw` by the user always works.
///
/// What the chain enforces: credit never exceeds the QVUSD held; a spend needs a bound key hash,
/// the next nonce, an unused authorization hash, the per-spend and per-day caps and enough credit.
/// What it does NOT enforce: the EVM cannot verify ML-DSA-65. The desk verifies the lattice
/// signature off-chain before it calls `spend`; the authorization hash is in the event.
contract PQSpendGate2 {
    address constant HTS = address(0x167);
    int64 constant SUCCESS = 22;
    int64 constant ALREADY = 194;
    uint256 public constant MAX_CREDIT_PER_CALL = 100;
    uint256 public constant MAX_MIGRATED_CREDIT = 1000;

    address public immutable token;
    address public immutable treasury;
    uint256 public immutable maxPerSpend;
    uint256 public immutable maxPerDay;
    uint256 public immutable threshold;

    address[] public guardians;
    mapping(address => bool) public isGuardian;
    mapping(address => bool) public isDesk;
    bool public paused;
    bool public migrationOpen = true;

    uint256 public totalCredit;
    uint256 public totalSpent;
    uint256 public totalMigrated;
    mapping(address => uint256) public creditOf;
    mapping(address => bytes32) public pqKeyOf;
    mapping(address => uint64) public nonceOf;
    mapping(address => uint256) public dayOf;
    mapping(address => uint256) public spentToday;
    mapping(bytes32 => bool) public usedAuth;
    mapping(bytes32 => bool) public usedRef;
    mapping(address => bool) public migrated;

    mapping(bytes32 => mapping(address => bool)) public approvedBy;
    mapping(bytes32 => uint256) public approvals;
    mapping(bytes32 => bool) public executed;

    event Bound(address indexed user, bytes32 pkHash, bool byDesk);
    event Credited(address indexed user, uint256 amount, bytes32 indexed ref, address indexed desk);
    event Spent(address indexed user, uint256 amount, bytes32 indexed service, bytes32 authHash, uint64 nonce);
    event Withdrawn(address indexed user, uint256 amount);
    event Migrated(address indexed user, bytes32 pkHash, uint256 credit, uint64 nonce);
    event MigrationClosed(address indexed by);
    event ToTreasury(address indexed desk, uint256 amount);
    event Paused(address indexed by);
    event Approved(bytes32 indexed action, address indexed guardian, uint256 approvals);
    event Executed(bytes32 indexed action, string what);
    event Revoked(bytes32 indexed action, address indexed guardian, uint256 approvals);

    constructor(
        address token_,
        address treasury_,
        address[] memory guardians_,
        uint256 threshold_,
        address[] memory desks_,
        uint256 maxPerSpend_,
        uint256 maxPerDay_
    ) {
        require(maxPerSpend_ > 0 && maxPerDay_ >= maxPerSpend_, "caps");
        require(threshold_ >= 2 && threshold_ <= guardians_.length, "threshold");
        require(treasury_ != address(0), "treasury");
        for (uint256 i = 0; i < guardians_.length; i++) {
            require(guardians_[i] != address(0) && !isGuardian[guardians_[i]], "guardian");
            isGuardian[guardians_[i]] = true;
            guardians.push(guardians_[i]);
        }
        for (uint256 i = 0; i < desks_.length; i++) isDesk[desks_[i]] = true;
        token = token_;
        treasury = treasury_;
        threshold = threshold_;
        maxPerSpend = maxPerSpend_;
        maxPerDay = maxPerDay_;
    }

    modifier onlyDesk() {
        require(isDesk[msg.sender], "desk");
        require(!paused, "paused");
        _;
    }

    function guardianCount() external view returns (uint256) {
        return guardians.length;
    }

    function associate() external returns (int64 code) {
        code = IHTSGate2(HTS).associateToken(address(this), token);
        require(code == SUCCESS || code == ALREADY, "assoc");
    }

    /// QVUSD held but not owed to any user: spend income, migration and top-up headroom.
    function spare() public view returns (uint256) {
        uint256 held = IERC20View2(token).balanceOf(address(this));
        return held > totalCredit ? held - totalCredit : 0;
    }

    function bindKey(bytes32 pkHash) external {
        require(pkHash != bytes32(0), "key");
        pqKeyOf[msg.sender] = pkHash;
        emit Bound(msg.sender, pkHash, false);
    }

    function deskBind(address user, bytes32 pkHash) public onlyDesk {
        require(pkHash != bytes32(0), "key");
        require(pqKeyOf[user] == bytes32(0), "bound");
        pqKeyOf[user] = pkHash;
        emit Bound(user, pkHash, true);
    }

    /// Credit backed 1:1 by QVUSD this contract holds. Each ref once (starter credit, a refund).
    function credit(address user, uint256 amount, bytes32 ref) public onlyDesk {
        require(amount > 0 && amount <= MAX_CREDIT_PER_CALL, "amount");
        require(ref != bytes32(0) && !usedRef[ref], "ref");
        require(totalCredit + amount <= IERC20View2(token).balanceOf(address(this)), "backing");
        usedRef[ref] = true;
        totalCredit += amount;
        creditOf[user] += amount;
        emit Credited(user, amount, ref, msg.sender);
    }

    function onboard(address user, bytes32 pkHash, uint256 amount, bytes32 ref) external onlyDesk {
        if (pqKeyOf[user] == bytes32(0)) deskBind(user, pkHash);
        else require(pqKeyOf[user] == pkHash, "bound");
        credit(user, amount, ref);
    }

    function spend(address user, uint256 amount, bytes32 service, bytes32 authHash, uint64 nonce) external onlyDesk {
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
        totalSpent += amount;
        emit Spent(user, amount, service, authHash, nonce);
    }

    /// Escape hatch: a user can always take back unspent credit, paused or not.
    function withdraw(uint256 amount) external returns (int64 code) {
        require(amount > 0 && creditOf[msg.sender] >= amount, "credit");
        creditOf[msg.sender] -= amount;
        totalCredit -= amount;
        code = IHTSGate2(HTS).transferToken(token, address(this), msg.sender, int64(uint64(amount)));
        require(code == SUCCESS, "hts");
        emit Withdrawn(msg.sender, amount);
    }

    /// One-way import of v1 users (each once): key hash, credit and nonce as read from v1.
    function migrate(address[] calldata users, bytes32[] calldata keys, uint256[] calldata credits, uint64[] calldata nonces) external onlyDesk {
        require(migrationOpen, "closed");
        require(users.length == keys.length && users.length == credits.length && users.length == nonces.length, "input");
        uint256 add = 0;
        for (uint256 i = 0; i < users.length; i++) {
            address u = users[i];
            require(u != address(0) && keys[i] != bytes32(0), "input");
            require(!migrated[u] && pqKeyOf[u] == bytes32(0), "migrated");
            require(credits[i] <= MAX_MIGRATED_CREDIT, "amount");
            migrated[u] = true;
            pqKeyOf[u] = keys[i];
            nonceOf[u] = nonces[i];
            creditOf[u] = credits[i];
            add += credits[i];
            emit Migrated(u, keys[i], credits[i], nonces[i]);
        }
        totalCredit += add;
        totalMigrated += add;
        require(totalCredit <= IERC20View2(token).balanceOf(address(this)), "backing");
    }

    function closeMigration() external {
        require(isDesk[msg.sender] || isGuardian[msg.sender], "desk");
        migrationOpen = false;
        emit MigrationClosed(msg.sender);
    }

    /// A desk may move spare backing only to the fixed treasury (PQFaucet2), never anywhere else.
    function toTreasury(uint256 amount) external onlyDesk {
        require(amount > 0 && amount <= spare(), "spare");
        require(IHTSGate2(HTS).transferToken(token, address(this), treasury, int64(uint64(amount))) == SUCCESS, "hts");
        emit ToTreasury(msg.sender, amount);
    }

    function pause() external {
        require(isGuardian[msg.sender], "guardian");
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause(uint256 tag) external {
        bytes32 id = keccak256(abi.encode("unpause", tag));
        if (_approve(id)) {
            paused = false;
            emit Executed(id, "unpause");
        }
    }

    function setDesk(address desk_, bool on, uint256 tag) external {
        bytes32 id = keccak256(abi.encode("setDesk", desk_, on, tag));
        if (_approve(id)) {
            isDesk[desk_] = on;
            emit Executed(id, "setDesk");
        }
    }

    /// 2 of 3 guardians move spare backing (never users' credit) to any address.
    function sweep(address to, uint256 amount, uint256 tag) external {
        bytes32 id = keccak256(abi.encode("sweep", to, amount, tag));
        if (_approve(id)) {
            require(amount > 0 && amount <= spare(), "spare");
            require(IHTSGate2(HTS).transferToken(token, address(this), to, int64(uint64(amount))) == SUCCESS, "hts");
            emit Executed(id, "sweep");
        }
    }

    function replaceGuardian(address old_, address new_, uint256 tag) external {
        require(isGuardian[old_] && new_ != address(0) && !isGuardian[new_], "guardian");
        bytes32 id = keccak256(abi.encode("replaceGuardian", old_, new_, tag));
        if (_approve(id)) {
            for (uint256 i = 0; i < guardians.length; i++) if (guardians[i] == old_) guardians[i] = new_;
            isGuardian[old_] = false;
            isGuardian[new_] = true;
            emit Executed(id, "replaceGuardian");
        }
    }

    function revoke(bytes32 id) external {
        require(isGuardian[msg.sender], "guardian");
        require(!executed[id], "done");
        require(approvedBy[id][msg.sender], "not-approved");
        approvedBy[id][msg.sender] = false;
        approvals[id] -= 1;
        emit Revoked(id, msg.sender, approvals[id]);
    }

    function _approve(bytes32 id) internal returns (bool) {
        require(isGuardian[msg.sender], "guardian");
        require(!executed[id], "done");
        require(!approvedBy[id][msg.sender], "twice");
        approvedBy[id][msg.sender] = true;
        approvals[id] += 1;
        emit Approved(id, msg.sender, approvals[id]);
        if (approvals[id] >= threshold) {
            executed[id] = true;
            return true;
        }
        return false;
    }
}
