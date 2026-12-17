import {
  address,
  getAddressEncoder,
  getBase16Decoder,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getProgramDerivedAddress,
} from '@solana/kit'
import { Inflate } from 'pako'

import type {
  Address,
  Base64EncodedDataResponse,
  GetAccountInfoApi,
  GetGenesisHashApi,
  GetMultipleAccountsApi,
  Rpc,
} from '@solana/kit'

export const BPF_LOADER_UPGRADEABLE_ID =
  'BPFLoaderUpgradeab1e11111111111111111111111'
export const LOADER_V4_ID = 'LoaderV411111111111111111111111111111111111'
export const PROGRAM_METADATA_PROGRAM_ID = address(
  'ProgM6JCCvbYkfKqJYHePx4xxSUSqJp7rh8Lyv7nk7S',
)
export const PROGRAM_DATA_ELF_OFFSET = 45
export const LOADER_V4_ELF_OFFSET = 48
const LOADER_V4_FINALIZED = 2
const SECURITY_TXT_BEGIN = new TextEncoder().encode(
  '=======BEGIN SECURITY.TXT V1=======\0',
)
const SECURITY_TXT_END = new TextEncoder().encode(
  '=======END SECURITY.TXT V1=======\0',
)
const ELF_HEADER_LENGTH = 64
const SECTION_HEADER_LENGTH = 64
const ELF_MAGIC = '\x7fELF'
const PMP_METADATA_DISCRIMINATOR = 2
const PMP_DATA_OFFSET = 96
const PMP_ENCODING_NONE = 0
const PMP_ENCODING_BASE58 = 2
const PMP_ENCODING_BASE64 = 3
const PMP_DATA_SOURCE_EXTERNAL = 2
const MAX_INFLATED_LENGTH = 10 * 1024 * 1024
const OTTERSEC_STATUS_URL = 'https://verify.osec.io/status/'
const OTTERSEC_TIMEOUT_MS = 5000
const PROGRAM_INFO_CONCURRENCY = 1
const MAX_MULTIPLE_ACCOUNTS = 100
const MAINNET_GENESIS_HASH = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const mainnetChecks = new WeakMap<ProgramInfoRpc, Promise<boolean>>()
const OTTERSEC_FIELDS = [
  ['repo_url', 'repoUrl'],
  ['commit', 'commit'],
  ['last_verified_at', 'lastVerifiedAt'],
  ['message', 'message'],
] as const

export type DataSlice = { offset: number; length: number }

export type AccountData = { owner: string; data: Uint8Array }

/**
 * The few RPC reads program info needs; `programInfoRpc` backs it with a Kit RPC.
 */
export type ProgramInfoRpc = {
  getGenesisHash(): Promise<string>
  getAccount(
    account: Address,
    dataSlice?: DataSlice,
  ): Promise<AccountData | null>
  getMultipleAccounts(
    accounts: Address[],
    dataSlice?: DataSlice,
  ): Promise<(AccountData | null)[]>
}

type ProgramInfoKitRpc = Rpc<
  GetAccountInfoApi & GetMultipleAccountsApi & GetGenesisHashApi
>

const base58 = getBase58Decoder()
const base64 = getBase64Encoder()

function toAccountData(
  account: { owner: Address; data: Base64EncodedDataResponse } | null,
): AccountData | null {
  return (
    account && {
      owner: account.owner,
      data: new Uint8Array(base64.encode(account.data[0])),
    }
  )
}

export function programInfoRpc(rpc: ProgramInfoKitRpc): ProgramInfoRpc {
  return {
    getGenesisHash: () => rpc.getGenesisHash().send(),
    getAccount: async (account, dataSlice) =>
      toAccountData(
        (
          await rpc
            .getAccountInfo(account, { encoding: 'base64', dataSlice })
            .send()
        ).value,
      ),
    getMultipleAccounts: async (accounts, dataSlice) =>
      (
        await rpc
          .getMultipleAccounts(accounts, { encoding: 'base64', dataSlice })
          .send()
      ).value.map(toAccountData),
  }
}

export type DeployInfo = {
  lastDeploySlot: number
  upgradeAuthority: string | null
}

export type VerifiedBuild = {
  isVerified: boolean
  repoUrl?: string
  commit?: string
  lastVerifiedAt?: string
  message?: string
}

export type ProgramInfo = {
  name?: string
  loader: string
  programData?: string
  upgradeAuthority?: string | null
  lastDeploySlot?: number
  metadata?: unknown
  verifiedBuild?: VerifiedBuild
} & Record<string, unknown>

type ProgramInfoParts = {
  loader: string
  programData?: string
  deploy?: DeployInfo
  securityTxt?: Record<string, string>
  metadata?: unknown
  verifiedBuild?: VerifiedBuild
}

export type ElfHeader = { shoff: number; shnum: number; shstrndx: number }

export type SectionHeader = { nameOffset: number; offset: number; size: number }

function view(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength)
}

function u16(data: Uint8Array, offset: number): number {
  return view(data).getUint16(offset, true)
}

function u32(data: Uint8Array, offset: number): number {
  return view(data).getUint32(offset, true)
}

function u64(data: Uint8Array, offset: number): number {
  return Number(view(data).getBigUint64(offset, true))
}

function latin1(data: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...data.subarray(start, end))
}

function indexOfBytes(data: Uint8Array, needle: Uint8Array, from = 0): number {
  const last = data.length - needle.length
  for (let i = data.indexOf(needle[0], from); i >= 0 && i <= last;) {
    if (needle.every((byte, j) => data[i + j] === byte)) {
      return i
    }
    i = data.indexOf(needle[0], i + 1)
  }
  return -1
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

export function parseProgramAccount(data: Uint8Array): string | undefined {
  const buf = data
  if (buf.length < 36 || u32(buf, 0) !== 2) {
    return undefined
  }
  return base58.decode(buf.subarray(4, 36))
}

export function parseProgramDataHeader(
  data: Uint8Array,
): DeployInfo | undefined {
  const buf = data
  if (buf.length < PROGRAM_DATA_ELF_OFFSET || u32(buf, 0) !== 3) {
    return undefined
  }
  return {
    lastDeploySlot: u64(buf, 4),
    upgradeAuthority:
      buf[12] === 1
        ? base58.decode(buf.subarray(13, PROGRAM_DATA_ELF_OFFSET))
        : null,
  }
}

export function parseLoaderV4Header(data: Uint8Array): DeployInfo | undefined {
  const buf = data
  if (buf.length < LOADER_V4_ELF_OFFSET) {
    return undefined
  }
  const status = u64(buf, 40)
  if (status > LOADER_V4_FINALIZED) {
    return undefined
  }
  return {
    lastDeploySlot: u64(buf, 0),
    upgradeAuthority:
      status === LOADER_V4_FINALIZED
        ? null
        : base58.decode(buf.subarray(8, 40)),
  }
}

export function parseElfHeader(data: Uint8Array): ElfHeader | undefined {
  const buf = data
  if (
    buf.length < ELF_HEADER_LENGTH ||
    latin1(buf, 0, 4) !== ELF_MAGIC ||
    buf[4] !== 2 ||
    buf[5] !== 1 ||
    u16(buf, 0x3a) !== SECTION_HEADER_LENGTH
  ) {
    return undefined
  }
  const shnum = u16(buf, 0x3c)
  const shstrndx = u16(buf, 0x3e)
  if (shnum === 0 || shstrndx >= shnum) {
    return undefined
  }
  return { shoff: u64(buf, 0x28), shnum, shstrndx }
}

export function parseSectionHeaders(
  data: Uint8Array,
  shnum: number,
): SectionHeader[] | undefined {
  const buf = data
  if (buf.length < shnum * SECTION_HEADER_LENGTH) {
    return undefined
  }
  return Array.from({ length: shnum }, (_, i) => {
    const at = i * SECTION_HEADER_LENGTH
    return {
      nameOffset: u32(buf, at),
      offset: u64(buf, at + 0x18),
      size: u64(buf, at + 0x20),
    }
  })
}

export function findSection(
  sections: SectionHeader[],
  shstrtab: Uint8Array,
  name: string,
): SectionHeader | undefined {
  const buf = shstrtab
  return sections.find(section => {
    if (section.nameOffset >= buf.length) {
      return false
    }
    const end = buf.indexOf(0, section.nameOffset)
    return latin1(buf, section.nameOffset, end < 0 ? buf.length : end) === name
  })
}

export async function programMetadataAddress(
  program: Address,
  seed: string,
): Promise<Address> {
  const seed16 = new Uint8Array(16)
  new TextEncoder().encodeInto(seed, seed16)
  const [pda] = await getProgramDerivedAddress({
    programAddress: PROGRAM_METADATA_PROGRAM_ID,
    seeds: [getAddressEncoder().encode(program), seed16],
  })
  return pda
}

function inflateCapped(data: Uint8Array): Uint8Array {
  const inflator = new Inflate()
  const chunks: Uint8Array[] = []
  let size = 0
  inflator.onData = chunk => {
    size += chunk.length
    if (size > MAX_INFLATED_LENGTH) {
      throw new Error(`Inflated data exceeds ${MAX_INFLATED_LENGTH} bytes`)
    }
    chunks.push(chunk)
  }
  inflator.push(data, true)
  if (inflator.err) {
    throw new Error(inflator.msg)
  }
  return concatBytes(chunks)
}

export function decodeProgramMetadata(data: Uint8Array): string | undefined {
  const buf = data
  if (buf.length <= PMP_DATA_OFFSET || buf[0] !== PMP_METADATA_DISCRIMINATOR) {
    return undefined
  }
  const dataLength = u32(buf, 87)
  if (PMP_DATA_OFFSET + dataLength > buf.length) {
    return undefined
  }
  let payload: Uint8Array = buf.subarray(
    PMP_DATA_OFFSET,
    PMP_DATA_OFFSET + dataLength,
  )
  if (buf[86] === PMP_DATA_SOURCE_EXTERNAL) {
    return base58.decode(payload.subarray(0, 32))
  }
  if (buf[84] === 1 || buf[84] === 2) {
    try {
      payload = inflateCapped(payload)
    } catch {
      return undefined
    }
  }
  if (buf[83] === PMP_ENCODING_NONE) {
    return getBase16Decoder().decode(payload)
  }
  if (buf[83] === PMP_ENCODING_BASE58) {
    return base58.decode(payload)
  }
  if (buf[83] === PMP_ENCODING_BASE64) {
    return getBase64Decoder().decode(payload)
  }
  return new TextDecoder().decode(payload)
}

export function parseSecurityTxt(
  data: Uint8Array,
): Record<string, string> | undefined {
  const buf = data
  const begin = indexOfBytes(buf, SECURITY_TXT_BEGIN)
  if (begin < 0) {
    return undefined
  }
  const start = begin + SECURITY_TXT_BEGIN.length
  const end = indexOfBytes(buf, SECURITY_TXT_END, start)
  if (end < 0) {
    return undefined
  }
  const parts = new TextDecoder().decode(buf.subarray(start, end)).split('\0')
  if (parts.at(-1) === '') {
    parts.pop()
  }
  const fields: Record<string, string> = {}
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const key = parts[i].replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
    fields[key] = parts[i + 1]
  }
  return fields
}

export function toVerifiedBuild(json: unknown): VerifiedBuild | undefined {
  if (
    typeof json !== 'object' ||
    json === null ||
    !('is_verified' in json) ||
    typeof json.is_verified !== 'boolean'
  ) {
    return undefined
  }
  const result: VerifiedBuild = { isVerified: json.is_verified }
  for (const [from, to] of OTTERSEC_FIELDS) {
    const value: unknown = (json as Record<string, unknown>)[from]
    if (typeof value === 'string' && value !== '') {
      result[to] = value
    }
  }
  return result
}

export function composeProgramInfo({
  loader,
  programData,
  deploy,
  securityTxt,
  metadata,
  verifiedBuild,
}: ProgramInfoParts): ProgramInfo {
  const { name, ...securityFields } = securityTxt ?? {}
  const onChain = {
    loader,
    programData,
    upgradeAuthority: deploy?.upgradeAuthority,
    lastDeploySlot: deploy?.lastDeploySlot,
  }
  // first spread fixes the key order, the second keeps security.txt from overriding on-chain facts
  return {
    name,
    ...onChain,
    ...securityFields,
    ...onChain,
    metadata,
    verifiedBuild,
  }
}

export function fetchSlice(
  rpc: ProgramInfoRpc,
  account: Address,
  offset: number,
  length: number,
): Promise<AccountData | null> {
  return rpc.getAccount(account, { offset, length })
}

export async function fetchRodata(
  rpc: ProgramInfoRpc,
  account: Address,
  elfOffset: number,
  elfHeader: Uint8Array,
): Promise<Uint8Array | undefined> {
  const elf = parseElfHeader(elfHeader)
  if (!elf) {
    return undefined
  }
  const table = await fetchSlice(
    rpc,
    account,
    elfOffset + elf.shoff,
    elf.shnum * SECTION_HEADER_LENGTH,
  )
  const sections = table && parseSectionHeaders(table.data, elf.shnum)
  if (!sections) {
    return undefined
  }
  const strtab = sections[elf.shstrndx]
  const shstrtab = await fetchSlice(
    rpc,
    account,
    elfOffset + strtab.offset,
    strtab.size,
  )
  const rodata = shstrtab && findSection(sections, shstrtab.data, '.rodata')
  if (!rodata) {
    return undefined
  }
  const body = await fetchSlice(
    rpc,
    account,
    elfOffset + rodata.offset,
    rodata.size,
  )
  return body?.data
}

function isMainnet(rpc: ProgramInfoRpc): Promise<boolean> {
  let check = mainnetChecks.get(rpc)
  if (check === undefined) {
    check = rpc.getGenesisHash().then(hash => hash === MAINNET_GENESIS_HASH)
    mainnetChecks.set(rpc, check)
  }
  return check
}

async function loadVerifiedBuild(
  rpc: ProgramInfoRpc,
  programId: string,
): Promise<VerifiedBuild | undefined> {
  if (!(await isMainnet(rpc))) {
    return undefined
  }
  const res = await fetch(OTTERSEC_STATUS_URL + programId, {
    signal: AbortSignal.timeout(OTTERSEC_TIMEOUT_MS),
  })
  return res.ok ? toVerifiedBuild(await res.json()) : undefined
}

/**
 * OtterSec verifies mainnet deployments only, so other clusters get no status.
 */
export function fetchVerifiedBuild(
  rpc: ProgramInfoRpc,
  programId: string,
): Promise<VerifiedBuild | undefined> {
  return orUndefined(
    loadVerifiedBuild(rpc, programId),
    `OtterSec verified build of ${programId}`,
  )
}

async function orUndefined<T>(
  promise: Promise<T>,
  what: string,
): Promise<T | undefined> {
  try {
    return await promise
  } catch (e) {
    console.warn(`Cannot load ${what}`, e)
    return undefined
  }
}

async function untilDeadline<T>(
  promise: Promise<T>,
  deadline: AbortSignal,
  what: string,
): Promise<T | undefined> {
  if (deadline.aborted) {
    console.warn(`Skipped loading ${what}: deadline passed`)
    return undefined
  }
  let onAbort = () => {}
  const timedOut = new Promise<undefined>(resolve => {
    onAbort = () => {
      console.warn(`Timed out loading ${what}`)
      resolve(undefined)
    }
    deadline.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([orUndefined(promise, what), timedOut])
  } finally {
    deadline.removeEventListener('abort', onAbort)
  }
}

async function fetchAccounts(
  rpc: ProgramInfoRpc,
  keys: Address[],
  dataSlice?: DataSlice,
): Promise<(AccountData | null)[]> {
  const chunks: Address[][] = []
  for (let i = 0; i < keys.length; i += MAX_MULTIPLE_ACCOUNTS) {
    chunks.push(keys.slice(i, i + MAX_MULTIPLE_ACCOUNTS))
  }
  const results = await Promise.all(
    chunks.map(chunk => rpc.getMultipleAccounts(chunk, dataSlice)),
  )
  return results.flat()
}

function decodeMetadata(account: AccountData | null | undefined): unknown {
  const text = account ? decodeProgramMetadata(account.data) : undefined
  if (text === undefined) {
    return undefined
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

type ElfLocation = { account: Address; offset: number; header: Uint8Array }

type ProgramEntry = ProgramInfoParts & { id: string; elf?: ElfLocation }

function toEntry(
  id: string,
  account: AccountData,
  metadata: unknown,
): ProgramEntry {
  const loader = account.owner
  if (loader === LOADER_V4_ID) {
    return {
      id,
      loader,
      metadata,
      deploy: parseLoaderV4Header(account.data),
      elf: {
        account: address(id),
        offset: LOADER_V4_ELF_OFFSET,
        header: account.data.subarray(LOADER_V4_ELF_OFFSET),
      },
    }
  }
  if (loader === BPF_LOADER_UPGRADEABLE_ID) {
    return {
      id,
      loader,
      metadata,
      programData: parseProgramAccount(account.data),
    }
  }
  return { id, loader, metadata }
}

async function loadProgramDataHeaders(
  rpc: ProgramInfoRpc,
  entries: ProgramEntry[],
  deadline: AbortSignal,
): Promise<ProgramEntry[]> {
  const upgradeable = entries.flatMap(entry =>
    entry.programData === undefined
      ? []
      : [{ entry, key: address(entry.programData) }],
  )
  if (upgradeable.length === 0) {
    return entries
  }
  const headers = await untilDeadline(
    fetchAccounts(
      rpc,
      upgradeable.map(u => u.key),
      { offset: 0, length: PROGRAM_DATA_ELF_OFFSET + ELF_HEADER_LENGTH },
    ),
    deadline,
    'programdata headers',
  )
  const withHeaders = new Map<ProgramEntry, ProgramEntry>()
  upgradeable.forEach(({ entry, key }, i) => {
    const head = headers?.[i]
    if (head) {
      withHeaders.set(entry, {
        ...entry,
        deploy: parseProgramDataHeader(head.data),
        elf: {
          account: key,
          offset: PROGRAM_DATA_ELF_OFFSET,
          header: head.data.subarray(PROGRAM_DATA_ELF_OFFSET),
        },
      })
    }
  })
  return entries.map(entry => withHeaders.get(entry) ?? entry)
}

async function loadSecurityTxts(
  rpc: ProgramInfoRpc,
  entries: ProgramEntry[],
  deadline: AbortSignal,
): Promise<Map<string, Record<string, string> | undefined>> {
  const result = new Map<string, Record<string, string> | undefined>()
  const queue = entries.flatMap(({ id, elf }) =>
    elf === undefined ? [] : [{ id, elf }],
  )
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { id, elf } = next
      const rodata = await untilDeadline(
        fetchRodata(rpc, elf.account, elf.offset, elf.header),
        deadline,
        `security.txt of ${id}`,
      )
      result.set(id, rodata && parseSecurityTxt(rodata))
    }
  }
  await Promise.all(Array.from({ length: PROGRAM_INFO_CONCURRENCY }, worker))
  return result
}

async function loadVerifiedBuilds(
  rpc: ProgramInfoRpc,
  entries: ProgramEntry[],
  deadline: AbortSignal,
): Promise<Map<string, VerifiedBuild | undefined>> {
  const ids = entries
    .filter(
      ({ loader }) =>
        loader === BPF_LOADER_UPGRADEABLE_ID || loader === LOADER_V4_ID,
    )
    .map(({ id }) => id)
  const builds = await Promise.all(
    ids.map(id =>
      untilDeadline(
        fetchVerifiedBuild(rpc, id),
        deadline,
        `OtterSec verified build of ${id}`,
      ),
    ),
  )
  return new Map(ids.map((id, i) => [id, builds[i]]))
}

/**
 * Loads program info of each distinct programId with batched account reads.
 * Whatever is not loaded when `deadline` aborts is left out; a program with no info maps to undefined.
 */
export async function getProgramInfos(
  rpc: ProgramInfoRpc,
  programIds: string[],
  deadline: AbortSignal,
): Promise<Map<string, ProgramInfo | undefined>> {
  const ids = [...new Set(programIds)]
  const infos = new Map<string, ProgramInfo | undefined>(
    ids.map(id => [id, undefined]),
  )
  const programs = ids.flatMap(id => {
    try {
      return [{ id, key: address(id) }]
    } catch (e) {
      console.warn(`Invalid program id ${id}`, e)
      return []
    }
  })
  const keys = programs.map(p => p.key)
  const [accounts, metadataAccounts] = await Promise.all([
    untilDeadline(
      fetchAccounts(rpc, keys, {
        offset: 0,
        length: LOADER_V4_ELF_OFFSET + ELF_HEADER_LENGTH,
      }),
      deadline,
      'program accounts',
    ),
    untilDeadline(
      Promise.all(
        keys.map(key => programMetadataAddress(key, 'security')),
      ).then(pdas => fetchAccounts(rpc, pdas)),
      deadline,
      'Program Metadata security accounts',
    ),
  ])
  if (accounts === undefined) {
    return infos
  }
  const entries = programs.flatMap(({ id }, i) => {
    const account = accounts[i]
    if (account === null) {
      console.warn(`Program account ${id} not found`)
      return []
    }
    return [toEntry(id, account, decodeMetadata(metadataAccounts?.[i]))]
  })
  const [[withHeaders, securityTxts], verifiedBuilds] = await Promise.all([
    loadProgramDataHeaders(rpc, entries, deadline).then(
      async loaded =>
        [loaded, await loadSecurityTxts(rpc, loaded, deadline)] as const,
    ),
    loadVerifiedBuilds(rpc, entries, deadline),
  ])
  for (const entry of withHeaders) {
    infos.set(
      entry.id,
      composeProgramInfo({
        loader: entry.loader,
        programData: entry.programData,
        deploy: entry.deploy,
        securityTxt: securityTxts.get(entry.id),
        metadata: entry.metadata,
        verifiedBuild: verifiedBuilds.get(entry.id),
      }),
    )
  }
  return infos
}
