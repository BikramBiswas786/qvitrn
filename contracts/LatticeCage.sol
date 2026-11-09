// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

interface IHTS {
    function associateToken(address account, address token) external returns (int64 responseCode);
    function transferToken(address token, address sender, address receiver, int64 amount)
        external
        returns (int64 responseCode);
}

/// Holds HTS units. No admin, no root update, no withdraw.
/// The only exit is a leaf sealed in `root` at construction.
/// leaf = keccak256(abi.encode(to, amount, sigHash, nonce))
/// sigHash is keccak256 of an ML-DSA-65 signature. This contract does not run that check.
contract LatticeCage {
    address constant HTS = address(0x167);
    int64 constant SUCCESS = 22;
    int64 constant ALREADY = 194;

    bytes32 public immutable root;
    address public immutable token;
    mapping(bytes32 => bool) public used;

    event Released(address indexed to, int64 amount, bytes32 sigHash, uint256 nonce);

    constructor(bytes32 root_, address token_) {
        root = root_;
        token = token_;
    }

    function associate() external returns (int64 code) {
        code = IHTS(HTS).associateToken(address(this), token);
        require(code == SUCCESS || code == ALREADY, "assoc");
    }

    function release(address to, int64 amount, bytes32 sigHash, uint256 nonce, bytes32[] calldata proof) external {
        bytes32 leaf = keccak256(abi.encode(to, amount, sigHash, nonce));
        require(!used[leaf], "used");
        bytes32 h = leaf;
        uint256 n = proof.length;
        for (uint256 i = 0; i < n; i++) {
            bytes32 p = proof[i];
            h = h < p ? keccak256(abi.encodePacked(h, p)) : keccak256(abi.encodePacked(p, h));
        }
        require(h == root, "proof");
        used[leaf] = true;
        int64 code = IHTS(HTS).transferToken(token, address(this), to, amount);
        require(code == SUCCESS, "hts");
        emit Released(to, amount, sigHash, nonce);
    }
}
