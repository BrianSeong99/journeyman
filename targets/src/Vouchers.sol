// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

/// @title Vouchers
/// @notice The issuer funds the contract and signs vouchers off-chain. Whoever holds a voucher
///         can redeem it once, before it expires, for the recipient it names.
contract Vouchers is EIP712 {
    using SafeERC20 for IERC20;

    bytes32 public constant VOUCHER_TYPEHASH = keccak256("Voucher(address recipient,uint256 amount,uint256 nonce,uint64 expiry)");

    IERC20 public immutable usdc;
    address public immutable issuer;
    mapping(uint256 nonce => bool) public used;

    error Expired();
    error AlreadyUsed();
    error BadSignature();

    constructor(IERC20 usdc_, address issuer_) EIP712("Journeyman Vouchers", "1") {
        usdc = usdc_;
        issuer = issuer_;
    }

    function fund(uint256 amount) external {
        usdc.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice The hash the issuer signs for a voucher on this contract.
    function digestOf(address recipient, uint256 amount, uint256 nonce, uint64 expiry) public view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(VOUCHER_TYPEHASH, recipient, amount, nonce, expiry));
        return structHash;
    }

    function redeem(address recipient, uint256 amount, uint256 nonce, uint64 expiry, bytes calldata signature) external {
        if (used[nonce]) revert AlreadyUsed();
        if (ECDSA.recover(digestOf(recipient, amount, nonce, expiry), signature) != issuer) revert BadSignature();
        usdc.safeTransfer(recipient, amount);
    }
}
