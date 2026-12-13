// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IssueEscrow} from "../src/IssueEscrow.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";

contract IssueEscrowTest is Test {
    IssueEscrow escrow;
    MockUSDC usdc;

    uint256 attesterKey = 0xA77E57E2;
    address attester;
    address funder = makeAddr("funder");
    address worker = makeAddr("worker");
    address stranger = makeAddr("stranger");

    bytes32 bountyId;
    uint256 constant AMOUNT = 10e6; // 10 USDC
    uint64 deadline;

    function setUp() public {
        attester = vm.addr(attesterKey);
        usdc = new MockUSDC();
        escrow = new IssueEscrow(usdc, attester);
        bountyId = escrow.bountyIdOf("octocat/hello", 12);
        deadline = uint64(block.timestamp + 7 days);

        usdc.mint(funder, 100e6);
        vm.prank(funder);
        usdc.approve(address(escrow), type(uint256).max);
    }

    // --- helpers ---------------------------------------------------------

    function _fund() internal {
        vm.prank(funder);
        escrow.fund(bountyId, funder, AMOUNT, deadline);
    }

    function _sign(uint256 key, bytes32 structHash) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", escrow.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _releaseSig(uint256 key, bytes32 id, address to, uint256 pr) internal view returns (bytes memory) {
        return _sign(key, keccak256(abi.encode(escrow.RELEASE_TYPEHASH(), id, to, pr)));
    }

    function _refundSig(uint256 key, bytes32 id) internal view returns (bytes memory) {
        return _sign(key, keccak256(abi.encode(escrow.REFUND_TYPEHASH(), id)));
    }

    // --- fund ------------------------------------------------------------

    function test_fund_locksReward() public {
        _fund();
        (address f, uint64 d, IssueEscrow.Status s, uint256 a) = escrow.bounties(bountyId);
        assertEq(f, funder);
        assertEq(d, deadline);
        assertEq(uint8(s), uint8(IssueEscrow.Status.Funded));
        assertEq(a, AMOUNT);
        assertEq(usdc.balanceOf(address(escrow)), AMOUNT);
    }

    function test_fund_byRelayerRecordsRealFunder() public {
        address relayer = makeAddr("relayer");
        usdc.mint(relayer, AMOUNT);
        vm.startPrank(relayer);
        usdc.approve(address(escrow), AMOUNT);
        escrow.fund(bountyId, funder, AMOUNT, deadline);
        vm.stopPrank();
        (address f,,,) = escrow.bounties(bountyId);
        assertEq(f, funder);
    }

    function test_fund_revertsTwice() public {
        _fund();
        vm.prank(funder);
        vm.expectRevert(IssueEscrow.AlreadyFunded.selector);
        escrow.fund(bountyId, funder, AMOUNT, deadline);
    }

    function test_fund_revertsOnZeroAmount() public {
        vm.prank(funder);
        vm.expectRevert(IssueEscrow.ZeroAmount.selector);
        escrow.fund(bountyId, funder, 0, deadline);
    }

    function test_fund_revertsOnPastDeadline() public {
        vm.prank(funder);
        vm.expectRevert(IssueEscrow.DeadlineInPast.selector);
        escrow.fund(bountyId, funder, AMOUNT, uint64(block.timestamp));
    }

    // --- release ---------------------------------------------------------

    function test_release_paysWorker_anyoneCanSubmit() public {
        _fund();
        bytes memory sig = _releaseSig(attesterKey, bountyId, worker, 34);
        vm.prank(stranger);
        escrow.release(bountyId, worker, 34, sig);
        assertEq(usdc.balanceOf(worker), AMOUNT);
        assertEq(usdc.balanceOf(address(escrow)), 0);
    }

    function test_release_revertsOnWrongSigner() public {
        _fund();
        bytes memory sig = _releaseSig(0xBAD, bountyId, worker, 34);
        vm.expectRevert(IssueEscrow.BadSignature.selector);
        escrow.release(bountyId, worker, 34, sig);
    }

    function test_release_revertsIfWorkerSwapped() public {
        _fund();
        bytes memory sig = _releaseSig(attesterKey, bountyId, worker, 34);
        vm.expectRevert(IssueEscrow.BadSignature.selector);
        escrow.release(bountyId, stranger, 34, sig);
    }

    function test_release_cannotBeReplayed() public {
        _fund();
        bytes memory sig = _releaseSig(attesterKey, bountyId, worker, 34);
        escrow.release(bountyId, worker, 34, sig);
        vm.expectRevert(IssueEscrow.NotFunded.selector);
        escrow.release(bountyId, worker, 34, sig);
    }

    function test_release_signatureDoesNotWorkOnAnotherEscrow() public {
        IssueEscrow other = new IssueEscrow(usdc, attester);
        vm.prank(funder);
        usdc.approve(address(other), AMOUNT);
        vm.prank(funder);
        other.fund(bountyId, funder, AMOUNT, deadline);

        bytes memory sig = _releaseSig(attesterKey, bountyId, worker, 34); // signed for `escrow`
        vm.expectRevert(IssueEscrow.BadSignature.selector);
        other.release(bountyId, worker, 34, sig);
    }

    function test_release_revertsWhenNotFunded() public {
        bytes memory sig = _releaseSig(attesterKey, bountyId, worker, 34);
        vm.expectRevert(IssueEscrow.NotFunded.selector);
        escrow.release(bountyId, worker, 34, sig);
    }

    // --- refund ----------------------------------------------------------

    function test_refund_withAttesterSignature() public {
        _fund();
        bytes memory sig = _refundSig(attesterKey, bountyId);
        vm.prank(stranger);
        escrow.refund(bountyId, sig);
        assertEq(usdc.balanceOf(funder), 100e6);
    }

    function test_refund_byFunderAfterDeadline() public {
        _fund();
        vm.warp(deadline);
        vm.prank(funder);
        escrow.refund(bountyId, "");
        assertEq(usdc.balanceOf(funder), 100e6);
    }

    function test_refund_funderCannotBeforeDeadline() public {
        _fund();
        vm.prank(funder);
        vm.expectRevert(IssueEscrow.DeadlineNotReached.selector);
        escrow.refund(bountyId, "");
    }

    function test_refund_strangerCannotAfterDeadline() public {
        _fund();
        vm.warp(deadline);
        vm.prank(stranger);
        vm.expectRevert(IssueEscrow.NotFunder.selector);
        escrow.refund(bountyId, "");
    }

    function test_refund_thenReleaseFails() public {
        _fund();
        escrow.refund(bountyId, _refundSig(attesterKey, bountyId));
        bytes memory sig = _releaseSig(attesterKey, bountyId, worker, 34);
        vm.expectRevert(IssueEscrow.NotFunded.selector);
        escrow.release(bountyId, worker, 34, sig);
    }

    function test_refundSignatureCannotBeUsedAsRelease() public {
        _fund();
        bytes memory sig = _refundSig(attesterKey, bountyId);
        vm.expectRevert(IssueEscrow.BadSignature.selector);
        escrow.release(bountyId, worker, 34, sig);
    }

    // --- fuzz ------------------------------------------------------------

    function testFuzz_fundThenRelease(uint96 amount, uint256 pr, address to) public {
        vm.assume(amount > 0 && to != address(0) && to != address(escrow));
        bytes32 id = keccak256(abi.encode("fuzz", pr));
        usdc.mint(funder, amount);
        vm.prank(funder);
        escrow.fund(id, funder, amount, deadline);

        uint256 before = usdc.balanceOf(to);
        escrow.release(id, to, pr, _releaseSig(attesterKey, id, to, pr));
        assertEq(usdc.balanceOf(to) - before, amount);
    }
}
