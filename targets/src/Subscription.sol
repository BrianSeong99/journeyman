// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Subscription
/// @notice Recurring USDC payments. A subscriber approves this contract once; anyone may then
///         trigger the charge for a period that has come due, at the price the subscriber agreed to.
contract Subscription {
    using SafeERC20 for IERC20;

    struct Plan {
        address merchant;
        uint256 price;
        uint64 period;
    }

    struct Sub {
        uint256 price; // the price agreed at subscribe time
        uint64 paidUntil;
        bool active;
    }

    IERC20 public immutable usdc;
    Plan[] public plans;
    mapping(uint256 planId => mapping(address subscriber => Sub)) public subs;

    error BadPlan();
    error NotMerchant();
    error AlreadySubscribed();
    error NotActive();
    error NotDue();

    constructor(IERC20 usdc_) {
        usdc = usdc_;
    }

    function createPlan(uint256 price, uint64 period) external returns (uint256 planId) {
        if (price == 0 || period == 0) revert BadPlan();
        plans.push(Plan(msg.sender, price, period));
        return plans.length - 1;
    }

    /// @notice New price for future subscribers. Existing subscribers keep theirs.
    function setPrice(uint256 planId, uint256 newPrice) external {
        Plan storage plan = plans[planId];
        if (newPrice == 0) revert BadPlan();
        plan.price = newPrice;
    }

    function subscribe(uint256 planId) external {
        Plan storage plan = plans[planId];
        Sub storage s = subs[planId][msg.sender];
        if (s.active) revert AlreadySubscribed();
        subs[planId][msg.sender] = Sub(plan.price, uint64(block.timestamp) + plan.period, true);
        usdc.safeTransferFrom(msg.sender, plan.merchant, plan.price);
    }

    function cancel(uint256 planId) external {
        subs[planId][msg.sender].active = false;
    }

    /// @notice Collects one period's payment once the paid time has run out.
    function charge(uint256 planId, address subscriber) external {
        Plan storage plan = plans[planId];
        Sub storage s = subs[planId][subscriber];
        if (block.timestamp < s.paidUntil) revert NotDue();
        usdc.safeTransferFrom(subscriber, plan.merchant, s.price);
    }
}
