// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Splitter
/// @notice Splits every USDC deposit between fixed payees by share. Each payee pulls what it is owed.
contract Splitter {
    using SafeERC20 for IERC20;

    uint256 public constant WHOLE = 10_000; // shares are in basis points

    IERC20 public immutable usdc;
    address[] public payees;
    mapping(address => uint256) public shareBps;
    mapping(address => uint256) public released;
    uint256 public totalReceived;

    error BadShares();
    error NotPayee();
    error NothingDue();

    constructor(IERC20 usdc_, address[] memory payees_, uint256[] memory bps_) {
        if (payees_.length == 0 || payees_.length != bps_.length) revert BadShares();
        uint256 sum;
        for (uint256 i = 0; i < payees_.length; i++) {
            if (payees_[i] == address(0) || bps_[i] == 0 || shareBps[payees_[i]] != 0) revert BadShares();
            shareBps[payees_[i]] = bps_[i];
            payees.push(payees_[i]);
            sum += bps_[i];
        }
        usdc = usdc_;
    }

    function deposit(uint256 amount) external {
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        totalReceived += amount;
    }

    /// @notice What `payee` can pull right now.
    function due(address payee) public view returns (uint256) {
        return (totalReceived / WHOLE) * shareBps[payee] - released[payee];
    }

    function release(address payee) external returns (uint256 payment) {
        if (shareBps[payee] == 0) revert NotPayee();
        payment = due(payee);
        if (payment == 0) revert NothingDue();
        released[payee] = payment;
        usdc.safeTransfer(payee, payment);
    }
}
