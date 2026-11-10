// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

interface IHTSSwap {
    function associateToken(address account, address token) external returns (int64 responseCode);
    function transferToken(address token, address sender, address receiver, int64 amount) external returns (int64 responseCode);
}

/// Fixed-rate testnet counter. Not an AMM and not a market.
/// Pay whole HBAR. The same transaction sends QVUSD back, or it reverts and the HBAR stays in the wallet.
/// The rate cannot change. There is no withdraw. Inventory is whatever QVUSD this contract holds.
contract HbarQvusdSwap {
    address constant HTS = address(0x167);
    int64 constant SUCCESS = 22;
    int64 constant ALREADY = 194;

    address public immutable token;
    uint256 public constant TINYBARS_PER_HBAR = 100_000_000;
    uint256 public constant QVUSD_PER_HBAR = 50;
    uint256 public constant MAX_HBAR_PER_TX = 2;
    uint256 public constant MAX_QVUSD_PER_ADDRESS = 200;

    mapping(address => uint256) public bought;

    event Swapped(address indexed buyer, uint256 tinybars, uint256 qvusd);

    constructor(address token_) {
        token = token_;
    }

    function associate() external returns (int64 code) {
        code = IHTSSwap(HTS).associateToken(address(this), token);
        require(code == SUCCESS || code == ALREADY, "assoc");
    }

    function swap() external payable {
        require(msg.value > 0 && msg.value % TINYBARS_PER_HBAR == 0, "whole-hbar");
        uint256 hbar = msg.value / TINYBARS_PER_HBAR;
        require(hbar >= 1 && hbar <= MAX_HBAR_PER_TX, "size");
        uint256 qv = hbar * QVUSD_PER_HBAR;
        require(bought[msg.sender] + qv <= MAX_QVUSD_PER_ADDRESS, "cap");
        bought[msg.sender] += qv;
        require(IHTSSwap(HTS).transferToken(token, address(this), msg.sender, int64(uint64(qv))) == SUCCESS, "hts");
        emit Swapped(msg.sender, msg.value, qv);
    }
}
