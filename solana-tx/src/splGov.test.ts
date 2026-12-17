import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AccountRole, address } from '@solana/kit'

import {
  getInstructionDataFromBase64,
  serializeInstructionToBase64,
  toInstruction,
} from './splGov.ts'

// produced by @solana/spl-governance 0.3.28 serializeInstructionToBase64 for INSTRUCTION
const SPL_GOVERNANCE_BASE64 =
  'BUXjZb7yca11NQNnVl2kDaM23ByHm7FUinr8xVqpOR4EAAAAdRGbMXWAdYbj9KflzQ+JDpanU7EPzMdoHpRzoAgycPEAAeuoV386nk2D1U+EBP8ugV0QdRdEpwOLOGrgt3OKTVVJAQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkBABAAAAAeHnfwv+MMEKhrUAAAAAAA'

const INSTRUCTION = {
  programAddress: address('MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD'),
  accounts: [
    {
      address: address('8szGkuLTAux9XMgZ2vtY39jVSowEcpBfFfD8hXSEqdGC'),
      role: AccountRole.WRITABLE,
    },
    {
      address: address('Gruh6YKhDtH3yreu2G725ySoBfhNH6DBAtAaSDCt5aBr'),
      role: AccountRole.WRITABLE_SIGNER,
    },
    {
      address: address('11111111111111111111111111111111'),
      role: AccountRole.READONLY,
    },
    {
      address: address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),
      role: AccountRole.READONLY_SIGNER,
    },
  ],
  data: new Uint8Array([
    30, 30, 119, 240, 191, 227, 12, 16, 168, 107, 80, 0, 0, 0, 0, 0,
  ]),
}

test('serializeInstructionToBase64 matches @solana/spl-governance', () => {
  assert.equal(serializeInstructionToBase64(INSTRUCTION), SPL_GOVERNANCE_BASE64)
})

test('getInstructionDataFromBase64 decodes back to the instruction', () => {
  assert.deepEqual(
    toInstruction(getInstructionDataFromBase64(SPL_GOVERNANCE_BASE64)),
    INSTRUCTION,
  )
})

test('getInstructionDataFromBase64 rejects trailing and missing bytes', () => {
  const bytes = Buffer.from(SPL_GOVERNANCE_BASE64, 'base64')
  assert.throws(() =>
    getInstructionDataFromBase64(
      Buffer.concat([bytes, Buffer.from([0])]).toString('base64'),
    ),
  )
  assert.throws(() =>
    getInstructionDataFromBase64(bytes.subarray(0, -1).toString('base64')),
  )
})
