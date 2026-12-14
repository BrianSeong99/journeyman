# Security notes

Hashwick is a teaching library. It has not been audited and must not protect real funds.

- **One-time keys sign once.** Signing two messages with the same Lamport or WOTS key reveals enough secrets to forge a third. The Merkle scheme exists to manage this: it hands out each leaf exactly once.
- **The WOTS checksum is what stops forgery.** Without it, anyone can walk a chain forward and sign a digest with larger digits.
- **State must not be rolled back.** Restoring a Merkle tree from an old backup reuses leaves.
- **Hash-based signatures rest only on the hash function**, which is why they are a conservative choice against quantum computers. The cost is size.
