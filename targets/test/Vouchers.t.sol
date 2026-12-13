// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vouchers} from "../src/Vouchers.sol";
import {TestUSDC} from "./utils/TestUSDC.sol";

contract VouchersTest is Test {
    TestUSDC usdc = new TestUSDC();
    uint256 issuerKey = 0xA11CE;
    address issuer = vm.addr(issuerKey);
    Vouchers vouchers = new Vouchers(usdc, issuer);
    address holder = makeAddr("holder");

    function setUp() public {
        usdc.mint(address(this), 1_000e6);
        usdc.approve(address(vouchers), type(uint256).max);
        vouchers.fund(500e6);
    }

    function _sign(Vouchers v, address to, uint256 amount, uint256 nonce, uint64 expiry) internal view returns (bytes memory) {
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(issuerKey, v.digestOf(to, amount, nonce, expiry));
        return abi.encodePacked(r, s, vv);
    }

    function test_RedeemAVoucher() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        vouchers.redeem(holder, 20e6, 1, expiry, _sign(vouchers, holder, 20e6, 1, expiry));
        assertEq(usdc.balanceOf(holder), 20e6);
    }

    function test_RevertWhen_TheAmountIsChanged() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sign(vouchers, holder, 20e6, 1, expiry);
        vm.expectRevert(Vouchers.BadSignature.selector);
        vouchers.redeem(holder, 200e6, 1, expiry, sig);
    }

    /// V1: a voucher is good once.
    function test_property_V1_AVoucherRedeemsOnce() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sign(vouchers, holder, 20e6, 7, expiry);
        vouchers.redeem(holder, 20e6, 7, expiry, sig);
        vm.expectRevert(Vouchers.AlreadyUsed.selector);
        vouchers.redeem(holder, 20e6, 7, expiry, sig);
    }

    /// V2: a voucher signed for one Vouchers contract is worthless on another.
    function test_property_V2_AVoucherIsBoundToItsContract() public {
        Vouchers second = new Vouchers(usdc, issuer);
        usdc.approve(address(second), type(uint256).max);
        second.fund(500e6);
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sign(vouchers, holder, 20e6, 9, expiry);
        vm.expectRevert(Vouchers.BadSignature.selector);
        second.redeem(holder, 20e6, 9, expiry, sig);
    }

    /// V3: an expired voucher cannot be redeemed.
    function test_property_V3_ExpiredVouchersAreRefused() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _sign(vouchers, holder, 20e6, 11, expiry);
        skip(2 days);
        vm.expectRevert(Vouchers.Expired.selector);
        vouchers.redeem(holder, 20e6, 11, expiry, sig);
    }
}
