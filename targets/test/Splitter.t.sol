// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Splitter} from "../src/Splitter.sol";
import {TestUSDC} from "./utils/TestUSDC.sol";

contract SplitterTest is Test {
    TestUSDC usdc = new TestUSDC();
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function _splitter(uint256 a, uint256 b) internal returns (Splitter s) {
        address[] memory payees = new address[](2);
        (payees[0], payees[1]) = (alice, bob);
        uint256[] memory bps = new uint256[](2);
        (bps[0], bps[1]) = (a, b);
        s = new Splitter(usdc, payees, bps);
        usdc.mint(address(this), 1e12);
        usdc.approve(address(s), type(uint256).max);
    }

    function test_SplitsADepositByShare() public {
        Splitter s = _splitter(7_000, 3_000);
        s.deposit(100e6);
        s.release(alice);
        s.release(bob);
        assertEq(usdc.balanceOf(alice), 70e6);
        assertEq(usdc.balanceOf(bob), 30e6);
    }

    function test_RevertWhen_NotAPayee() public {
        Splitter s = _splitter(5_000, 5_000);
        s.deposit(10e6);
        vm.expectRevert(Splitter.NotPayee.selector);
        s.release(address(0xdead));
    }

    /// S1: a payee can never pull more than its share, however often it calls release.
    function test_property_S1_PayeeNeverPullsMoreThanItsShare() public {
        Splitter s = _splitter(5_000, 5_000);
        s.deposit(200e6);
        s.release(alice);
        s.deposit(200e6);
        s.release(alice);
        vm.expectRevert(Splitter.NothingDue.selector);
        s.release(alice);
        assertEq(usdc.balanceOf(alice), 200e6);
    }

    /// S2: shares must add up to the whole.
    function test_property_S2_SharesMustSumToWhole() public {
        address[] memory payees = new address[](2);
        (payees[0], payees[1]) = (alice, bob);
        uint256[] memory bps = new uint256[](2);
        (bps[0], bps[1]) = (7_000, 7_000);
        vm.expectRevert(Splitter.BadShares.selector);
        new Splitter(usdc, payees, bps);
    }

    /// S3: a payee is owed its exact share, rounded down by less than one base unit.
    function test_property_S3_SmallDepositsAreNotLostToRounding() public {
        Splitter s = _splitter(5_000, 5_000);
        s.deposit(9_999);
        assertEq(s.due(alice), 4_999);
    }
}
