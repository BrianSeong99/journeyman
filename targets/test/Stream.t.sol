// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Stream} from "../src/Stream.sol";
import {TestUSDC} from "./utils/TestUSDC.sol";

contract StreamTest is Test {
    TestUSDC usdc = new TestUSDC();
    Stream stream = new Stream(usdc);
    address payer = makeAddr("payer");
    address worker = makeAddr("worker");
    address other = makeAddr("other");
    uint64 t0;

    function setUp() public {
        t0 = uint64(block.timestamp);
        usdc.mint(payer, 10_000e6);
        vm.prank(payer);
        usdc.approve(address(stream), type(uint256).max);
    }

    function _create(address to, uint256 amount, uint64 length) internal returns (uint256 id) {
        vm.prank(payer);
        id = stream.create(to, amount, t0, t0 + length);
    }

    function test_VestsLinearly() public {
        uint256 id = _create(worker, 100e6, 100);
        skip(25);
        assertEq(stream.vested(id), 25e6);
        vm.prank(worker);
        stream.withdraw(id);
        assertEq(usdc.balanceOf(worker), 25e6);
    }

    function test_RevertWhen_SomeoneElseWithdraws() public {
        uint256 id = _create(worker, 100e6, 100);
        skip(50);
        vm.expectRevert(Stream.NotRecipient.selector);
        stream.withdraw(id);
    }

    /// T1: canceling pays the recipient what vested and returns only the rest to the sender.
    function test_property_T1_CancelReturnsOnlyTheUnvestedPart() public {
        uint256 id = _create(worker, 100e6, 100);
        _create(other, 100e6, 100);
        uint256 before = usdc.balanceOf(payer);
        skip(50);
        vm.prank(payer);
        stream.cancel(id);
        assertEq(usdc.balanceOf(worker), 50e6, "recipient keeps what vested");
        assertEq(usdc.balanceOf(payer) - before, 50e6, "sender gets the rest");
        assertEq(usdc.balanceOf(address(stream)), 100e6, "the other stream is untouched");
    }

    /// T2: a stream never pays out more than was deposited, however late the withdrawal.
    function test_property_T2_NeverVestsMoreThanTheDeposit() public {
        uint256 id = _create(worker, 100e6, 100);
        _create(other, 100e6, 100);
        skip(200);
        assertEq(stream.vested(id), 100e6);
        vm.prank(worker);
        stream.withdraw(id);
        assertEq(usdc.balanceOf(worker), 100e6);
    }

    /// T3: a stream needs a start before its end.
    function test_property_T3_RejectsAnEmptyWindow() public {
        vm.prank(payer);
        vm.expectRevert(Stream.BadWindow.selector);
        stream.create(worker, 100e6, t0 + 10, t0 + 10);
    }
}
