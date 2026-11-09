// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

interface IHTS {
    function associateToken(address account, address token) external returns (int64 responseCode);
    function transferToken(address token, address sender, address receiver, int64 amount)
        external
        returns (int64 responseCode);
}

/// Starter QVUSD. No admin, no withdraw, no mint.
/// Each sender may take `amount` once. The bytes32 is keccak256 of an
/// ML-DSA-65 signature. This contract does not run that check.
/// A caller can pass any non-zero hash. The desk refuses a service
/// whose published signature does not verify. Hedera still moves the
/// token with a classical account key.
contract ServicePass {
    address constant HTS = address(0x167);
    int64 constant SUCCESS = 22;
    int64 constant ALREADY = 194;

    address public immutable token;
    int64 public immutable amount;

    mapping(address => bool) public claimed;
    mapping(address => bytes32) public sigHashOf;

    event Claimed(address indexed account, int64 amount, bytes32 sigHash);

    constructor(address token_, int64 amount_) {
        require(amount_ > 0, "amount");
        token = token_;
        amount = amount_;
    }

    function associate() external returns (int64 code) {
        code = IHTS(HTS).associateToken(address(this), token);
        require(code == SUCCESS || code == ALREADY, "assoc");
    }

    function claim(bytes32 sigHash) external returns (int64 code) {
        require(!claimed[msg.sender], "claimed");
        require(sigHash != bytes32(0), "sig");
        code = IHTS(HTS).transferToken(token, address(this), msg.sender, amount);
        require(code == SUCCESS, "hts");
        claimed[msg.sender] = true;
        sigHashOf[msg.sender] = sigHash;
        emit Claimed(msg.sender, amount, sigHash);
    }
}
