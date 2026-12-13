// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IssueEscrow} from "../src/IssueEscrow.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";

/// Drives the escrow with random funds, releases and refunds and tracks what
/// should be locked. The invariant: the contract always holds exactly that much.
contract Handler is Test {
    IssueEscrow public escrow;
    MockUSDC public usdc;
    uint256 internal attesterKey;
    address internal funder = makeAddr("funder");

    bytes32[] public ids;
    uint256 public locked;
    uint256 public paidOut;
    uint256 public refunded;
    uint256 public funded;

    constructor(IssueEscrow escrow_, MockUSDC usdc_, uint256 attesterKey_) {
        escrow = escrow_;
        usdc = usdc_;
        attesterKey = attesterKey_;
        vm.prank(funder);
        usdc.approve(address(escrow), type(uint256).max);
    }

    function _sign(bytes32 structHash) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(attesterKey, keccak256(abi.encodePacked("\x19\x01", escrow.domainSeparator(), structHash)));
        return abi.encodePacked(r, s, v);
    }

    function fund(uint96 amount, uint32 extra) external {
        amount = uint96(bound(amount, 1, 1e12));
        bytes32 id = keccak256(abi.encode("b", ids.length));
        usdc.mint(funder, amount);
        vm.prank(funder);
        escrow.fund(id, funder, amount, uint64(block.timestamp + 1 + extra));
        ids.push(id);
        locked += amount;
        funded += amount;
    }

    function release(uint256 pick, address worker, uint256 pr) external {
        if (ids.length == 0 || worker == address(0) || worker == address(escrow)) return;
        bytes32 id = ids[pick % ids.length];
        (,, IssueEscrow.Status status, uint256 amount) = escrow.bounties(id);
        bytes memory sig = _sign(keccak256(abi.encode(escrow.RELEASE_TYPEHASH(), id, worker, pr)));
        if (status != IssueEscrow.Status.Funded) {
            vm.expectRevert(IssueEscrow.NotFunded.selector);
            escrow.release(id, worker, pr, sig);
            return;
        }
        escrow.release(id, worker, pr, sig);
        locked -= amount;
        paidOut += amount;
    }

    function refund(uint256 pick) external {
        if (ids.length == 0) return;
        bytes32 id = ids[pick % ids.length];
        (,, IssueEscrow.Status status, uint256 amount) = escrow.bounties(id);
        bytes memory sig = _sign(keccak256(abi.encode(escrow.REFUND_TYPEHASH(), id)));
        if (status != IssueEscrow.Status.Funded) {
            vm.expectRevert(IssueEscrow.NotFunded.selector);
            escrow.refund(id, sig);
            return;
        }
        escrow.refund(id, sig);
        locked -= amount;
        refunded += amount;
    }

    function warp(uint32 by) external {
        vm.warp(block.timestamp + by);
    }
}

contract IssueEscrowInvariantTest is Test {
    IssueEscrow escrow;
    MockUSDC usdc;
    Handler handler;

    function setUp() public {
        uint256 key = 0xA77E57E2;
        usdc = new MockUSDC();
        escrow = new IssueEscrow(usdc, vm.addr(key));
        handler = new Handler(escrow, usdc, key);
        targetContract(address(handler));
    }

    /// The escrow holds exactly the sum of bounties still in the Funded state.
    function invariant_balanceEqualsLockedBounties() public view {
        assertEq(usdc.balanceOf(address(escrow)), handler.locked());
    }

    /// Every unit that came in is either still locked, paid out or refunded.
    function invariant_nothingCreatedOrLost() public view {
        assertEq(handler.funded(), handler.locked() + handler.paidOut() + handler.refunded());
    }
}
