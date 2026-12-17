import {
  AccountRole,
  addCodecSizePrefix,
  getAddressCodec,
  getArrayCodec,
  getBase64Decoder,
  getBase64Encoder,
  getBooleanCodec,
  getBytesCodec,
  getStructCodec,
  getU32Codec,
  isSignerRole,
  isWritableRole,
} from '@solana/kit'

import type { AccountMeta, Address, Instruction } from '@solana/kit'

/**
 * SPL Governance `InstructionData` borsh layout, as stored in a proposal transaction:
 * the format of `solana-program-library/governance` dump-transaction-instruction-messages.
 */
const instructionDataCodec = getStructCodec([
  ['programId', getAddressCodec()],
  [
    'accounts',
    getArrayCodec(
      getStructCodec([
        ['pubkey', getAddressCodec()],
        ['isSigner', getBooleanCodec()],
        ['isWritable', getBooleanCodec()],
      ]),
    ),
  ],
  ['data', addCodecSizePrefix(getBytesCodec(), getU32Codec())],
])

export type SplGovInstructionData = {
  programId: Address
  accounts: { pubkey: Address; isSigner: boolean; isWritable: boolean }[]
  data: Uint8Array
}

function toRole(isSigner: boolean, isWritable: boolean): AccountRole {
  if (isSigner) {
    return isWritable
      ? AccountRole.WRITABLE_SIGNER
      : AccountRole.READONLY_SIGNER
  }
  return isWritable ? AccountRole.WRITABLE : AccountRole.READONLY
}

export function serializeInstructionToBase64(ix: Instruction): string {
  const bytes = instructionDataCodec.encode({
    programId: ix.programAddress,
    accounts: (ix.accounts ?? []).map(meta => ({
      pubkey: meta.address,
      isSigner: isSignerRole(meta.role),
      isWritable: isWritableRole(meta.role),
    })),
    data: ix.data ?? new Uint8Array(),
  })
  return getBase64Decoder().decode(bytes)
}

/**
 * Decodes base64 SPL Governance instruction data; throws unless the bytes are exactly one `InstructionData`.
 */
export function getInstructionDataFromBase64(
  base64: string,
): SplGovInstructionData {
  const bytes = getBase64Encoder().encode(base64)
  const [decoded, offset] = instructionDataCodec.read(bytes, 0)
  if (offset !== bytes.length) {
    throw new Error(
      `SPL Governance instruction data has ${bytes.length - offset} trailing bytes`,
    )
  }
  return {
    programId: decoded.programId,
    accounts: decoded.accounts,
    data: new Uint8Array(decoded.data),
  }
}

export function toInstruction(
  decoded: SplGovInstructionData,
): Instruction & { accounts: AccountMeta[]; data: Uint8Array } {
  return {
    programAddress: decoded.programId,
    accounts: decoded.accounts.map(a => ({
      address: a.pubkey,
      role: toRole(a.isSigner, a.isWritable),
    })),
    data: decoded.data,
  }
}
