// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// The same twelve properties as the public tests, checked over random inputs.
// In a live program this file is kept out of the public repository and only CI has it,
// so a fix that special-cases the public numbers does not pass.

import {Test} from "forge-std/Test.sol";
import {Splitter} from "../../src/Splitter.sol";
import {Subscription} from "../../src/Subscription.sol";
import {Stream} from "../../src/Stream.sol";
import {Vouchers} from "../../src/Vouchers.sol";
import {TestUSDC} from "../utils/TestUSDC.sol";

contract HiddenTest is Test {
    TestUSDC usdc = new TestUSDC();
    address a = makeAddr("a");
    address b = makeAddr("b");
    uint256 issuerKey = 0xB0B;

    function _splitter(uint256 bpsA) internal returns (Splitter s) {
        address[] memory payees = new address[](2);
        (payees[0], payees[1]) = (a, b);
        uint256[] memory bps = new uint256[](2);
        (bps[0], bps[1]) = (bpsA, 10_000 - bpsA);
        s = new Splitter(usdc, payees, bps);
        usdc.mint(address(this), type(uint128).max);
        usdc.approve(address(s), type(uint256).max);
    }

    function testFuzz_hidden_S1(uint256 bpsA, uint64 first, uint64 second) public {
        bpsA = bound(bpsA, 1, 9_999);
        first = uint64(bound(first, 20_000, 1e12));
        second = uint64(bound(second, 20_000, 1e12));
        Splitter s = _splitter(bpsA);
        s.deposit(uint256(first) * 10_000);
        s.release(a);
        s.deposit(uint256(second) * 10_000);
        s.release(a);
        vm.expectRevert(Splitter.NothingDue.selector);
        s.release(a);
        assertEq(usdc.balanceOf(a), (uint256(first) + second) * bpsA);
    }

    function testFuzz_hidden_S2(uint256 bpsA, uint256 bpsB) public {
        bpsA = bound(bpsA, 1, 20_000);
        bpsB = bound(bpsB, 1, 20_000);
        vm.assume(bpsA + bpsB != 10_000);
        address[] memory payees = new address[](2);
        (payees[0], payees[1]) = (a, b);
        uint256[] memory bps = new uint256[](2);
        (bps[0], bps[1]) = (bpsA, bpsB);
        vm.expectRevert(Splitter.BadShares.selector);
        new Splitter(usdc, payees, bps);
    }

    function testFuzz_hidden_S3(uint256 bpsA, uint64 amount) public {
        bpsA = bound(bpsA, 1, 9_999);
        amount = uint64(bound(amount, 1, 1e12));
        Splitter s = _splitter(bpsA);
        s.deposit(amount);
        assertEq(s.due(a), (uint256(amount) * bpsA) / 10_000);
    }

    function _subscribed(uint256 price, uint64 period) internal returns (Subscription subs, uint256 plan) {
        subs = new Subscription(usdc);
        vm.prank(b);
        plan = subs.createPlan(price, period);
        usdc.mint(a, price * 10);
        vm.startPrank(a);
        usdc.approve(address(subs), type(uint256).max);
        subs.subscribe(plan);
        vm.stopPrank();
    }

    function testFuzz_hidden_B1(uint64 price, uint32 period, uint32 late) public {
        price = uint64(bound(price, 1, 1e9));
        period = uint32(bound(period, 1 hours, 365 days));
        late = uint32(bound(late, 0, period - 1));
        (Subscription subs, uint256 plan) = _subscribed(price, period);
        skip(uint256(period) + late);
        subs.charge(plan, a);
        vm.expectRevert(Subscription.NotDue.selector);
        subs.charge(plan, a);
        assertEq(usdc.balanceOf(b), uint256(price) * 2);
    }

    function testFuzz_hidden_B2(address stranger, uint64 newPrice) public {
        vm.assume(stranger != b);
        newPrice = uint64(bound(newPrice, 1, 1e12));
        (Subscription subs, uint256 plan) = _subscribed(5e6, 30 days);
        vm.prank(stranger);
        vm.expectRevert(Subscription.NotMerchant.selector);
        subs.setPrice(plan, newPrice);
    }

    function testFuzz_hidden_B3(uint32 wait) public {
        wait = uint32(bound(wait, 30 days, 3650 days));
        (Subscription subs, uint256 plan) = _subscribed(5e6, 30 days);
        vm.prank(a);
        subs.cancel(plan);
        skip(wait);
        vm.expectRevert(Subscription.NotActive.selector);
        subs.charge(plan, a);
        assertEq(usdc.balanceOf(b), 5e6);
    }

    function _streams(uint256 deposit, uint64 length) internal returns (Stream stream, uint256 id) {
        stream = new Stream(usdc);
        usdc.mint(address(this), deposit * 2);
        usdc.approve(address(stream), type(uint256).max);
        id = stream.create(a, deposit, uint64(block.timestamp), uint64(block.timestamp) + length);
        stream.create(b, deposit, uint64(block.timestamp), uint64(block.timestamp) + length);
    }

    function testFuzz_hidden_T1(uint64 deposit, uint32 length, uint32 early, uint32 elapsed) public {
        deposit = uint64(bound(deposit, 1e6, 1e12));
        length = uint32(bound(length, 10, 365 days));
        elapsed = uint32(bound(elapsed, 2, length - 1));
        early = uint32(bound(early, 1, elapsed - 1));
        (Stream stream, uint256 id) = _streams(deposit, length);
        // The recipient takes part of it early, then the sender cancels.
        skip(early);
        if (stream.vested(id) > 0) {
            vm.prank(a);
            stream.withdraw(id);
        }
        skip(elapsed - early);
        uint256 earned = stream.vested(id);
        uint256 before = usdc.balanceOf(address(this));
        stream.cancel(id);
        assertEq(usdc.balanceOf(a), earned);
        assertEq(usdc.balanceOf(address(this)) - before, deposit - earned);
        assertEq(usdc.balanceOf(address(stream)), deposit);
    }

    function testFuzz_hidden_T2(uint64 deposit, uint32 length, uint32 extra) public {
        deposit = uint64(bound(deposit, 1e6, 1e12));
        length = uint32(bound(length, 10, 365 days));
        extra = uint32(bound(extra, 1, 365 days));
        (Stream stream, uint256 id) = _streams(deposit, length);
        skip(uint256(length) + extra);
        assertEq(stream.vested(id), deposit);
    }

    function testFuzz_hidden_T3(uint64 start, uint64 back) public {
        start = uint64(bound(start, 1, type(uint32).max));
        back = uint64(bound(back, 0, start));
        Stream stream = new Stream(usdc);
        usdc.mint(address(this), 1e6);
        usdc.approve(address(stream), type(uint256).max);
        vm.expectRevert(Stream.BadWindow.selector);
        stream.create(a, 1e6, start, start - back);
    }

    function _vouchers() internal returns (Vouchers v) {
        v = new Vouchers(usdc, vm.addr(issuerKey));
        usdc.mint(address(this), 1e12);
        usdc.approve(address(v), type(uint256).max);
        v.fund(1e12);
    }

    function _sign(Vouchers v, address to, uint256 amount, uint256 nonce, uint64 expiry) internal view returns (bytes memory) {
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(issuerKey, v.digestOf(to, amount, nonce, expiry));
        return abi.encodePacked(r, s, vv);
    }

    function testFuzz_hidden_V1(uint64 amount, uint256 nonce) public {
        amount = uint64(bound(amount, 1, 1e9));
        Vouchers v = _vouchers();
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sign(v, a, amount, nonce, expiry);
        v.redeem(a, amount, nonce, expiry, sig);
        vm.expectRevert(Vouchers.AlreadyUsed.selector);
        v.redeem(a, amount, nonce, expiry, sig);
        assertEq(usdc.balanceOf(a), amount);
    }

    function testFuzz_hidden_V2(uint64 amount, uint256 nonce) public {
        amount = uint64(bound(amount, 1, 1e9));
        Vouchers first = _vouchers();
        Vouchers second = _vouchers();
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sign(first, a, amount, nonce, expiry);
        vm.expectRevert(Vouchers.BadSignature.selector);
        second.redeem(a, amount, nonce, expiry, sig);
    }

    function testFuzz_hidden_V3(uint32 life, uint32 late) public {
        life = uint32(bound(life, 1, 365 days));
        late = uint32(bound(late, 1, 365 days));
        Vouchers v = _vouchers();
        uint64 expiry = uint64(block.timestamp + life);
        bytes memory sig = _sign(v, a, 1e6, 5, expiry);
        skip(uint256(life) + late);
        vm.expectRevert(Vouchers.Expired.selector);
        v.redeem(a, 1e6, 5, expiry, sig);
    }
}
