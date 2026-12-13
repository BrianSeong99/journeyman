// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IssueEscrow} from "../src/IssueEscrow.sol";
import {MockUSDC} from "../test/mocks/MockUSDC.sol";

/// Deploys IssueEscrow.
///   USDC_ADDRESS      USDC ERC-20 (Arc testnet: 0x3600000000000000000000000000000000000000).
///                     Leave unset on a local anvil chain to deploy MockUSDC instead.
///   ATTESTER_ADDRESS  Address of the bounty server's attester key.
contract Deploy is Script {
    function run() external {
        address attester = vm.envAddress("ATTESTER_ADDRESS");
        address usdc = vm.envOr("USDC_ADDRESS", address(0));

        vm.startBroadcast();
        if (usdc == address(0)) {
            require(block.chainid == 31337, "USDC_ADDRESS is required off anvil");
            usdc = address(new MockUSDC());
            console.log("MockUSDC:", usdc);
        }
        IssueEscrow escrow = new IssueEscrow(IERC20(usdc), attester);
        vm.stopBroadcast();

        console.log("IssueEscrow:", address(escrow));
    }
}
