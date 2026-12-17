import { parseEventData, parseInstruction } from '@codama/dynamic-parsers'
import { rootNodeFromAnchor } from '@codama/nodes-from-anchor'
import {
  address,
  createAddressWithSeed,
  getBase64Encoder,
  getProgramDerivedAddress,
  isSignerRole,
  isWritableRole,
} from '@solana/kit'
import {
  ADDRESS_LOOKUP_TABLE_PROGRAM_ADDRESS,
  AddressLookupTableInstruction,
  parseAddressLookupTableInstruction,
} from '@solana-program/address-lookup-table'
import {
  COMPUTE_BUDGET_PROGRAM_ADDRESS,
  ComputeBudgetInstruction,
  parseComputeBudgetInstruction,
} from '@solana-program/compute-budget'
import {
  LOADER_V3_PROGRAM_ADDRESS,
  LoaderV3Instruction,
  parseLoaderV3Instruction,
} from '@solana-program/loader-v3'
import { MEMO_PROGRAM_ADDRESS } from '@solana-program/memo'
import {
  STAKE_PROGRAM_ADDRESS,
  StakeInstruction,
  parseStakeInstruction,
} from '@solana-program/stake'
import {
  SYSTEM_PROGRAM_ADDRESS,
  SystemInstruction,
  parseSystemInstruction,
} from '@solana-program/system'
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  AssociatedTokenInstruction,
  TOKEN_PROGRAM_ADDRESS,
  TokenInstruction,
  parseAssociatedTokenInstruction,
  parseTokenInstruction,
} from '@solana-program/token'
import {
  TOKEN_2022_PROGRAM_ADDRESS,
  Token2022Instruction,
  parseToken2022Instruction,
} from '@solana-program/token-2022'
import { inflate } from 'pako'

import splGovernanceIdl from './idl/gov.json'
import { decodeProgramMetadata, programMetadataAddress } from './programInfo'

import type { EventNode, InstructionNode, RootNode } from '@codama/nodes'
import type { AnchorIdl } from '@codama/nodes-from-anchor'
import type {
  AccountLookupMeta,
  AccountMeta,
  Address,
  GetMultipleAccountsApi,
  Instruction,
  ReadonlyUint8Array,
  Rpc,
} from '@solana/kit'

export type ParsableInstruction = Instruction & {
  accounts: readonly AccountMeta[]
  data: ReadonlyUint8Array
}

export type ParsedInstruction = {
  name: string | undefined
  data: unknown
  accounts: Record<string, string>
}

export type ParsedEvent = { name: string | undefined; data: unknown }

export type IdlRpc = Rpc<GetMultipleAccountsApi>

export type IdlCache = Map<string, Promise<RootNode | null>>

// Local IDL registry for programs that publish no IDL on chain
const LOCAL_IDL_REGISTRY = new Map<string, unknown>([
  ['GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw', splGovernanceIdl],
  ['GovMaiHfpVPw8BAM1mbdzgmSZYDw2tdP32J2fapoQoYs', splGovernanceIdl],
])

// Anchor IDL account: 8 B discriminator, 32 B authority, u32 length, zlib data
const ANCHOR_IDL_DATA_LENGTH_OFFSET = 40
const ANCHOR_IDL_DATA_OFFSET = 44

// Anchor IDL_IX_TAG: 0x0a69e9a778bcf440 (little-endian)
const ANCHOR_IDL_IX_TAG = [0x40, 0xf4, 0xbc, 0x78, 0xa7, 0xe9, 0x69, 0x0a]
const ANCHOR_IDL_VARIANTS = [
  'IdlCreate',
  'IdlCreateBuffer',
  'IdlWrite',
  'IdlSetBuffer',
  'IdlSetAuthority',
  'IdlClose',
  'IdlResize',
]

// Anchor `emit_cpi!` instruction tag: 0x1d9acb512ea545e4 (little-endian)
export const ANCHOR_EVENT_IX_TAG = [
  0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d,
]

type GeneratedParsed = {
  instructionType: number
  accounts?: Record<string, AccountMeta | undefined>
  data?: unknown
}

type NativeParser = (ix: ParsableInstruction) => ParsedInstruction

/**
 * Wraps a Codama-generated `parse<Program>Instruction`: its accounts follow the instruction's
 * account order, so whatever is left over is shown as remaining accounts.
 */
function nativeParser(
  names: Record<number, string>,
  parse: (ix: ParsableInstruction) => GeneratedParsed,
): NativeParser {
  return ix => {
    const parsed = parse(ix)
    const named = Object.keys(parsed.accounts ?? {})
    return {
      name: names[parsed.instructionType],
      data: parsed.data,
      accounts: describeAccounts(ix.accounts, i => named[i]),
    }
  }
}

const NATIVE_PARSERS = new Map<string, NativeParser>([
  [
    SYSTEM_PROGRAM_ADDRESS,
    nativeParser(SystemInstruction, ix => parseSystemInstruction(ix)),
  ],
  [
    COMPUTE_BUDGET_PROGRAM_ADDRESS,
    nativeParser(ComputeBudgetInstruction, ix =>
      parseComputeBudgetInstruction(ix),
    ),
  ],
  [
    TOKEN_PROGRAM_ADDRESS,
    nativeParser(TokenInstruction, ix => parseTokenInstruction(ix)),
  ],
  [
    TOKEN_2022_PROGRAM_ADDRESS,
    nativeParser(Token2022Instruction, ix => parseToken2022Instruction(ix)),
  ],
  [
    ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
    nativeParser(AssociatedTokenInstruction, ix =>
      parseAssociatedTokenInstruction(ix),
    ),
  ],
  [
    STAKE_PROGRAM_ADDRESS,
    nativeParser(StakeInstruction, ix => parseStakeInstruction(ix)),
  ],
  [
    ADDRESS_LOOKUP_TABLE_PROGRAM_ADDRESS,
    nativeParser(AddressLookupTableInstruction, ix =>
      parseAddressLookupTableInstruction(ix),
    ),
  ],
  [
    LOADER_V3_PROGRAM_ADDRESS,
    nativeParser(LoaderV3Instruction, ix => parseLoaderV3Instruction(ix)),
  ],
  [
    MEMO_PROGRAM_ADDRESS,
    ix => ({
      name: 'Memo',
      data: { memo: new TextDecoder().decode(ix.data) },
      accounts: describeAccounts(ix.accounts, () => 'signer'),
    }),
  ],
])

export function hasNativeParser(programId: string): boolean {
  return NATIVE_PARSERS.has(programId)
}

function describeAccount(meta: AccountMeta | AccountLookupMeta): string {
  const flags = [
    ...(isWritableRole(meta.role) ? ['writable'] : []),
    ...(isSignerRole(meta.role) ? ['signer'] : []),
  ]
  return flags.length ? `${meta.address} [${flags.join(', ')}]` : meta.address
}

function describeAccounts(
  accounts: readonly (AccountMeta | AccountLookupMeta)[],
  nameOf: (index: number) => string | undefined,
): Record<string, string> {
  const result: Record<string, string> = {}
  accounts.forEach((meta, i) => {
    let name = nameOf(i) ?? `remaining_${i}`
    if (name in result) {
      name = `${name}_${i}`
    }
    result[name] = describeAccount(meta)
  })
  return result
}

function unnamedAccounts(ix: ParsableInstruction): Record<string, string> {
  return describeAccounts(ix.accounts, i => `account_${i}`)
}

function lastNode<T>(path: readonly T[]): T {
  return path[path.length - 1]
}

function isCodamaRoot(idl: unknown): idl is RootNode {
  return (
    typeof idl === 'object' &&
    idl !== null &&
    (idl as { kind?: unknown }).kind === 'rootNode'
  )
}

/**
 * Codama root from a Codama IDL or an Anchor IDL (legacy or 0.30+), bound to `programId`
 * as old Anchor IDLs carry no program address.
 */
export function toRootNode(idl: unknown, programId: string): RootNode {
  const root = isCodamaRoot(idl) ? idl : rootNodeFromAnchor(idl as AnchorIdl)
  return {
    ...root,
    program: { ...root.program, publicKey: address(programId) },
  }
}

function inflateAnchorIdl(data: Uint8Array): unknown {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const length = view.getUint32(ANCHOR_IDL_DATA_LENGTH_OFFSET, true)
  const compressed = data.subarray(
    ANCHOR_IDL_DATA_OFFSET,
    ANCHOR_IDL_DATA_OFFSET + length,
  )
  return JSON.parse(new TextDecoder().decode(inflate(compressed)))
}

export async function anchorIdlAddress(programId: Address): Promise<Address> {
  const [base] = await getProgramDerivedAddress({
    programAddress: programId,
    seeds: [],
  })
  return createAddressWithSeed({
    baseAddress: base,
    programAddress: programId,
    seed: 'anchor:idl',
  })
}

/**
 * IDL published on chain: the Anchor `anchor:idl` account first, then the Program Metadata `idl` seed.
 */
export async function getOnChainIdl(
  rpc: IdlRpc,
  programId: Address,
): Promise<unknown> {
  const anchorAddress = await anchorIdlAddress(programId)
  const pmpAddress = await programMetadataAddress(programId, 'idl')
  const { value } = await rpc
    .getMultipleAccounts([anchorAddress, pmpAddress], { encoding: 'base64' })
    .send()
  const [anchorAccount, pmpAccount] = value.map(account =>
    account ? new Uint8Array(getBase64Encoder().encode(account.data[0])) : null,
  )
  if (anchorAccount) {
    try {
      const idl = inflateAnchorIdl(anchorAccount)
      console.debug('Anchor IDL found:', anchorAddress)
      return idl
    } catch (e) {
      console.warn(`Cannot decode Anchor IDL ${anchorAddress}`, e)
    }
  }
  if (pmpAccount) {
    try {
      const text = decodeProgramMetadata(pmpAccount)
      if (text === undefined) {
        throw new Error('Program Metadata account data cannot be decoded')
      }
      console.debug('Program Metadata IDL found:', pmpAddress)
      return JSON.parse(text)
    } catch (e) {
      console.warn(`Cannot decode Program Metadata IDL ${pmpAddress}`, e)
    }
  }
  console.warn(`No on-chain IDL found for program: ${programId}`)
  return null
}

async function loadRootNode(
  rpc: IdlRpc,
  programId: string,
): Promise<RootNode | null> {
  try {
    const idl =
      LOCAL_IDL_REGISTRY.get(programId) ??
      (await getOnChainIdl(rpc, address(programId)))
    return idl === null ? null : toRootNode(idl, programId)
  } catch (e) {
    console.warn(`Cannot load IDL for program: ${programId}`, e)
    return null
  }
}

/**
 * Codama root of the program's IDL, loaded once per program; native programs need none.
 */
export function getRootNode(
  cache: IdlCache,
  rpc: IdlRpc,
  programId: string,
): Promise<RootNode | null> {
  if (hasNativeParser(programId)) {
    return Promise.resolve(null)
  }
  let root = cache.get(programId)
  if (root === undefined) {
    root = loadRootNode(rpc, programId)
    cache.set(programId, root)
  }
  return root
}

function parseByRootNode(
  root: RootNode,
  ix: ParsableInstruction,
): ParsedInstruction | undefined {
  const parsed = parseInstruction(root, ix)
  if (!parsed) {
    return undefined
  }
  const names = parsed.accounts.map(a => a.name as string)
  return {
    name: (lastNode(parsed.path) as InstructionNode).name,
    data: parsed.data,
    accounts: describeAccounts(ix.accounts, i => names[i]),
  }
}

function startsWith(data: ReadonlyUint8Array, tag: number[]): boolean {
  return data.length > tag.length && tag.every((byte, i) => data[i] === byte)
}

/**
 * Anchor `emit_cpi!` self-invocation: the instruction data is the tag followed by the event.
 */
function tryParseAnchorCpiEvent(
  root: RootNode | null,
  ix: ParsableInstruction,
): ParsedInstruction | undefined {
  if (!startsWith(ix.data, ANCHOR_EVENT_IX_TAG)) {
    return undefined
  }
  const event = parseEvent(root, ix.data.subarray(ANCHOR_EVENT_IX_TAG.length))
  return (
    event && {
      name: `event: ${event.name}`,
      data: event.data,
      accounts: describeAccounts(ix.accounts, () => 'eventAuthority'),
    }
  )
}

function tryParseAnchorIdlInstruction(
  ix: ParsableInstruction,
): ParsedInstruction | undefined {
  if (!startsWith(ix.data, ANCHOR_IDL_IX_TAG)) {
    return undefined
  }
  const variant = ix.data[8]
  return {
    name: ANCHOR_IDL_VARIANTS[variant] ?? `IdlUnknown(${variant})`,
    data: {},
    accounts: unnamedAccounts(ix),
  }
}

export function parseOneInstruction(
  ix: ParsableInstruction,
  root: RootNode | null,
): ParsedInstruction {
  const programId = ix.programAddress
  try {
    const native = NATIVE_PARSERS.get(programId)
    const parsed = native
      ? native(ix)
      : (tryParseAnchorCpiEvent(root, ix) ??
        (root && parseByRootNode(root, ix)))
    if (parsed) {
      return parsed
    }
  } catch (e) {
    console.warn(`Cannot parse instruction of program: ${programId}`, e)
  }
  // Fallback: Anchor built-in IDL management instructions (not in any IDL)
  return (
    tryParseAnchorIdlInstruction(ix) ?? {
      name: undefined,
      data: 'failed to parse',
      accounts: unnamedAccounts(ix),
    }
  )
}

export function parseEvent(
  root: RootNode | null,
  data: ReadonlyUint8Array,
): ParsedEvent | undefined {
  if (!root) {
    return undefined
  }
  const parsed = parseEventData(root, data, {
    programAddress: root.program.publicKey,
  })
  return (
    parsed && {
      name: (lastNode(parsed.path) as EventNode).name,
      data: parsed.data,
    }
  )
}
