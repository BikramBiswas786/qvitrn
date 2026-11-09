// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

interface IHTSFaucet {
    function associateToken(address account, address token) external returns (int64 responseCode);
    function transferToken(address token, address sender, address receiver, int64 amount) external returns (int64 responseCode);
}

/// Contract-held onboarding faucet for the Q-VITRN desk (additive: PQSpendGate,
/// ServicePass and LatticeCage stay as they are).
///
/// The contract itself holds the starter HBAR and QVUSD. One `claim` per address,
/// ever, sends the starter HBAR (Hedera creates the account from the EVM alias),
/// a little QVUSD to the wallet and the starter credit backing into PQSpendGate.
///
/// What the chain enforces: one claim per address; a daily claim cap; hard
/// ceilings on every amount (no setting can exceed 2 HBAR, 100 QVUSD, a 3 HBAR
/// desk gas rebate or 500 claims a day); only a desk address can claim; any one guardian can pause;
/// unpause, desk changes, amount changes, guardian changes and withdrawals need
/// `threshold` distinct guardians calling with the same arguments.
///
/// What the chain does NOT enforce: who the user is. The desk checks the wallet's
/// ECDSA signature and the ML-DSA-65 signature off-chain before it calls `claim`.
/// The EVM cannot verify ML-DSA-65. Hedera still moves HBAR and QVUSD with classical keys.
contract PQFaucet {
    address constant HTS = address(0x167);
    int64 constant SUCCESS = 22;
    int64 constant ALREADY = 194;

    uint256 public constant MAX_HBAR_PER_CLAIM = 2e8; // tinybars (2 HBAR)
    uint256 public constant MAX_QVUSD_PER_CLAIM = 100;
    uint256 public constant MAX_CLAIMS_PER_DAY = 500;
    uint256 public constant MAX_DESK_REBATE = 3e8; // tinybars (3 HBAR)

    address public immutable token;
    address public immutable gate;
    uint256 public immutable threshold;

    address[] public guardians;
    mapping(address => bool) public isGuardian;
    mapping(address => bool) public isDesk;
    bool public paused;

    uint256 public hbarPerClaim;
    uint256 public qvusdToWallet;
    uint256 public qvusdToGate;
    uint256 public claimsPerDay;
    /// Gas refund to the desk that sent the claim, so setups do not draw down the desk's own HBAR.
    uint256 public deskRebate;

    uint256 public currentDay;
    uint256 public claimsToday;
    uint256 public totalClaims;
    mapping(address => bool) public claimed;
    mapping(address => bytes32) public pqKeyOf;

    mapping(bytes32 => mapping(address => bool)) public approvedBy;
    mapping(bytes32 => uint256) public approvals;
    mapping(bytes32 => bool) public executed;

    event Funded(address indexed from, uint256 tinybars);
    event Claimed(address indexed user, bytes32 pkHash, uint256 tinybars, uint256 qvusdToWallet, uint256 qvusdToGate, uint256 totalClaims);
    event Paused(address indexed by);
    event Approved(bytes32 indexed action, address indexed guardian, uint256 approvals);
    event Executed(bytes32 indexed action, string what);

    constructor(
        address token_,
        address gate_,
        address[] memory guardians_,
        uint256 threshold_,
        address desk_,
        uint256 hbarPerClaim_,
        uint256 qvusdToWallet_,
        uint256 qvusdToGate_,
        uint256 claimsPerDay_,
        uint256 deskRebate_
    ) {
        require(threshold_ >= 2 && threshold_ <= guardians_.length, "threshold");
        for (uint256 i = 0; i < guardians_.length; i++) {
            require(guardians_[i] != address(0) && !isGuardian[guardians_[i]], "guardian");
            isGuardian[guardians_[i]] = true;
            guardians.push(guardians_[i]);
        }
        token = token_;
        gate = gate_;
        threshold = threshold_;
        isDesk[desk_] = true;
        _setAmounts(hbarPerClaim_, qvusdToWallet_, qvusdToGate_, claimsPerDay_, deskRebate_);
    }

    receive() external payable {
        emit Funded(msg.sender, msg.value);
    }

    function guardianCount() external view returns (uint256) {
        return guardians.length;
    }

    function associate() external returns (int64 code) {
        code = IHTSFaucet(HTS).associateToken(address(this), token);
        require(code == SUCCESS || code == ALREADY, "assoc");
    }

    /// One claim per address, ever. Only a desk address can call it.
    function claim(address user, bytes32 pkHash) external {
        require(isDesk[msg.sender], "desk");
        require(!paused, "paused");
        require(user != address(0) && pkHash != bytes32(0), "input");
        require(!claimed[user], "claimed");
        uint256 today = block.timestamp / 1 days;
        if (today != currentDay) {
            currentDay = today;
            claimsToday = 0;
        }
        require(claimsToday < claimsPerDay, "day");
        require(address(this).balance >= hbarPerClaim + deskRebate, "hbar");
        claimed[user] = true;
        pqKeyOf[user] = pkHash;
        claimsToday += 1;
        totalClaims += 1;
        if (hbarPerClaim > 0) {
            (bool ok, ) = payable(user).call{value: hbarPerClaim}("");
            require(ok, "hbar-send");
        }
        if (qvusdToWallet > 0) {
            require(IHTSFaucet(HTS).transferToken(token, address(this), user, int64(uint64(qvusdToWallet))) == SUCCESS, "hts-user");
        }
        if (qvusdToGate > 0) {
            require(IHTSFaucet(HTS).transferToken(token, address(this), gate, int64(uint64(qvusdToGate))) == SUCCESS, "hts-gate");
        }
        if (deskRebate > 0) {
            (bool ok2, ) = payable(msg.sender).call{value: deskRebate}("");
            require(ok2, "rebate");
        }
        emit Claimed(user, pkHash, hbarPerClaim, qvusdToWallet, qvusdToGate, totalClaims);
    }

    /// Any one guardian can stop new claims at once.
    function pause() external {
        require(isGuardian[msg.sender], "guardian");
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause(uint256 tag) external {
        if (_approve(keccak256(abi.encode("unpause", tag)))) {
            paused = false;
            emit Executed(keccak256(abi.encode("unpause", tag)), "unpause");
        }
    }

    function setDesk(address desk_, bool on, uint256 tag) external {
        bytes32 id = keccak256(abi.encode("setDesk", desk_, on, tag));
        if (_approve(id)) {
            isDesk[desk_] = on;
            emit Executed(id, "setDesk");
        }
    }

    function setAmounts(uint256 hbar_, uint256 toWallet_, uint256 toGate_, uint256 perDay_, uint256 rebate_, uint256 tag) external {
        bytes32 id = keccak256(abi.encode("setAmounts", hbar_, toWallet_, toGate_, perDay_, rebate_, tag));
        if (_approve(id)) {
            _setAmounts(hbar_, toWallet_, toGate_, perDay_, rebate_);
            emit Executed(id, "setAmounts");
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

    function withdraw(address to, uint256 tinybars, uint256 qvusd, uint256 tag) external {
        bytes32 id = keccak256(abi.encode("withdraw", to, tinybars, qvusd, tag));
        if (_approve(id)) {
            if (tinybars > 0) {
                (bool ok, ) = payable(to).call{value: tinybars}("");
                require(ok, "hbar-send");
            }
            if (qvusd > 0) {
                require(IHTSFaucet(HTS).transferToken(token, address(this), to, int64(uint64(qvusd))) == SUCCESS, "hts");
            }
            emit Executed(id, "withdraw");
        }
    }

    function _setAmounts(uint256 hbar_, uint256 toWallet_, uint256 toGate_, uint256 perDay_, uint256 rebate_) internal {
        require(rebate_ <= MAX_DESK_REBATE, "rebate-cap");
        deskRebate = rebate_;
        require(hbar_ <= MAX_HBAR_PER_CLAIM, "hbar-cap");
        require(toWallet_ + toGate_ <= MAX_QVUSD_PER_CLAIM, "qvusd-cap");
        require(perDay_ > 0 && perDay_ <= MAX_CLAIMS_PER_DAY, "day-cap");
        hbarPerClaim = hbar_;
        qvusdToWallet = toWallet_;
        qvusdToGate = toGate_;
        claimsPerDay = perDay_;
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
