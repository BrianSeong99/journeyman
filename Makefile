.PHONY: setup test demo deploy-arc

# One-time: contract libraries and JS dependencies.
setup:
	cd contracts && forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.4.0 --no-git
	npm install

test:
	npm test

# Whole flow on a local chain with a fake GitHub. Board at http://localhost:8787
demo:
	npm run demo:local

# Needs ARC_RPC_URL, ATTESTER_ADDRESS, USDC_ADDRESS and a funded DEPLOYER_PRIVATE_KEY.
deploy-arc:
	cd contracts && forge script script/Deploy.s.sol --rpc-url $$ARC_RPC_URL --private-key $$DEPLOYER_PRIVATE_KEY --broadcast
