// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Subscription} from "../src/Subscription.sol";
import {TestUSDC} from "./utils/TestUSDC.sol";

contract SubscriptionTest is Test {
    TestUSDC usdc = new TestUSDC();
    Subscription subs = new Subscription(usdc);
    address merchant = makeAddr("merchant");
    address reader = makeAddr("reader");
    uint256 plan;

    function setUp() public {
        vm.prank(merchant);
        plan = subs.createPlan(5e6, 30 days);
        usdc.mint(reader, 1_000e6);
        vm.prank(reader);
        usdc.approve(address(subs), type(uint256).max);
    }

    function test_SubscribePaysTheFirstPeriod() public {
        vm.prank(reader);
        subs.subscribe(plan);
        assertEq(usdc.balanceOf(merchant), 5e6);
    }

    function test_ChargeWhenThePeriodEnds() public {
        vm.prank(reader);
        subs.subscribe(plan);
        vm.expectRevert(Subscription.NotDue.selector);
        subs.charge(plan, reader);
        skip(30 days);
        subs.charge(plan, reader);
        assertEq(usdc.balanceOf(merchant), 10e6);
    }

    function test_ExistingSubscribersKeepTheirPrice() public {
        vm.prank(reader);
        subs.subscribe(plan);
        vm.prank(merchant);
        subs.setPrice(plan, 50e6);
        skip(30 days);
        subs.charge(plan, reader);
        assertEq(usdc.balanceOf(merchant), 10e6);
    }

    /// B1: one charge per period.
    function test_property_B1_OneChargePerPeriod() public {
        vm.prank(reader);
        subs.subscribe(plan);
        skip(30 days);
        subs.charge(plan, reader);
        vm.expectRevert(Subscription.NotDue.selector);
        subs.charge(plan, reader);
    }

    /// B2: only the merchant sets the price of its plan.
    function test_property_B2_OnlyTheMerchantSetsThePrice() public {
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(Subscription.NotMerchant.selector);
        subs.setPrice(plan, 500e6);
    }

    /// B3: a canceled subscription is never charged again.
    function test_property_B3_NoChargeAfterCancel() public {
        vm.startPrank(reader);
        subs.subscribe(plan);
        subs.cancel(plan);
        vm.stopPrank();
        skip(30 days);
        vm.expectRevert(Subscription.NotActive.selector);
        subs.charge(plan, reader);
    }
}
