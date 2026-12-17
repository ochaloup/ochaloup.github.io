/* eslint-disable no-param-reassign, sonarjs/no-duplicate-string */

import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compileTransactionMessage,
  createSolanaRpcFromTransport,
  createTransactionMessage,
  decompileTransactionMessage,
  decompileTransactionMessageFetchingLookupTables,
  getBase58Decoder,
  getBase58Encoder,
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getCompiledTransactionMessageEncoder,
  getTransactionDecoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signature,
} from '@solana/kit'
import { createHttpTransportForSolanaRpc } from '@solana/rpc-transport-http'
import YAML from 'yaml'

import {
  ANCHOR_EVENT_IX_TAG,
  getRootNode,
  parseEvent,
  parseOneInstruction,
} from './parsers'
import { getProgramInfos, programInfoRpc } from './programInfo'
import {
  getInstructionDataFromBase64,
  serializeInstructionToBase64,
  toInstruction,
} from './splGov'

import type { IdlCache, ParsableInstruction } from './parsers'
import type { ProgramInfo, ProgramInfoRpc } from './programInfo'
import type {
  AccountMeta,
  Address,
  AddressesByLookupTableAddress,
  Blockhash,
  CompiledTransactionMessage,
  CompiledTransactionMessageWithLifetime,
  Instruction,
  ReadonlyUint8Array,
  Rpc,
  SolanaRpcApi,
  TransactionMessage,
  V1TransactionConfig,
} from '@solana/kit'

const COMMITMENT = 'confirmed'
const PROGRAM_INFO_LOADING = 'loading...'
const PROGRAM_INFO_UNAVAILABLE = 'not available (see browser console)'
const PROGRAM_INFO_DEADLINE_MS = 4000

type SolanaRpc = Rpc<SolanaRpcApi>

type CompiledMessage = CompiledTransactionMessage &
  CompiledTransactionMessageWithLifetime

type LatestBlockhash = { blockhash: Blockhash; lastValidBlockHeight: bigint }

type TransactionType = 'legacy' | 'v0' | 'v1' | 'from-chain' | 'splgov'

type InnerInstructionGroup = {
  index: number // parent instruction index (0-based)
  instructions: ParsableInstruction[]
}

type TransactionContext = {
  txData: unknown
  type: TransactionType
  instructions: ParsableInstruction[]
  rpc: SolanaRpc
  config?: V1TransactionConfig
  // instructions keeping their lookup table accounts, so a re-built v0 message stays small
  lookupInstructions?: readonly Instruction[]
  innerInstructions?: InnerInstructionGroup[]
  logMessages?: readonly string[]
}

type DecodedTransaction = Omit<TransactionContext, 'rpc'>

type ParsedData = {
  programId: string
  program?: ProgramInfo | string
  name: string | undefined
  data: unknown
  accounts?: Record<string, string>
}

type ParsedTransactionData = ParsedData & {
  ixNumber: number
  innerInstructions?: ParsedData[]
}

// A random account (found randomly as a first such account via clicking in explorer)
// owned by System Program that exists on all three networks (devnet, testnet, mainnet)
// We need an account to exists to not getting 'Simulation Failure:AccountNotFound'
export const RANDOM_FEE_PAYER = address(
  '2z9vpFpzn12nTrw3YUQBipBA2kSSc876Hy6KoeforKcf',
)

const base58Bytes = getBase58Encoder()
const base58String = getBase58Decoder()
const base64Bytes = getBase64Encoder()
const base64String = getBase64Decoder()

export const MESSAGE_HTML_ELEMENT_ID = 'messageInput'
export const MESSAGE_URL_NAME = 'message'
export const CLUSTER_HTML_ELEMENT_ID = 'clusterInput'
export const CLUSTER_URL_NAME = 'cluster'
export const PROGRAM_ID_HTML_ELEMENT_ID = 'programIdInput'
export const PROGRAM_ID_URL_NAME = 'program'

// --------------- MAIN SCREEN INITIALIZATION ----------------

export function fillHtmlInputState(
  document: Document,
  searchParams: URLSearchParams,
  searchParamKey: string,
  htmlElementId: string,
) {
  let searchParamValue = searchParams.get(searchParamKey)
  if (searchParamValue) {
    const decodedSearchParamValue = window.decodeURIComponent(searchParamValue)
    const htmlElement = document.getElementById(htmlElementId)
    if (
      !htmlElement ||
      !(
        htmlElement instanceof HTMLTextAreaElement ||
        htmlElement instanceof HTMLInputElement
      )
    ) {
      console.error(`Cannot find getElementById('${htmlElementId}') element`)
    } else {
      htmlElement.value = decodedSearchParamValue
    }
  } else {
    console.log(`No ${searchParamKey} parameter found in URL`)
  }
}

export function loadWindowState(document: Document) {
  let searchParams = new URLSearchParams(document.location.search)
  fillHtmlInputState(
    document,
    searchParams,
    MESSAGE_URL_NAME,
    MESSAGE_HTML_ELEMENT_ID,
  )
  fillHtmlInputState(
    document,
    searchParams,
    CLUSTER_URL_NAME,
    CLUSTER_HTML_ELEMENT_ID,
  )
  fillHtmlInputState(
    document,
    searchParams,
    PROGRAM_ID_URL_NAME,
    PROGRAM_ID_HTML_ELEMENT_ID,
  )
}

// --------------- MAIN SCREEN PROCESSING ----------------

export function handleWindowState(document: Document) {
  processOutput(document, '<i>Loading...</i>')
  let searchParams = ''

  const messageElement = document.getElementById(MESSAGE_HTML_ELEMENT_ID)
  if (!messageElement || !(messageElement instanceof HTMLTextAreaElement)) {
    console.error(
      `Cannot find getElementById('${MESSAGE_HTML_ELEMENT_ID}') element`,
    )
  } else {
    const message = messageElement.value
    if (message) {
      searchParams = MESSAGE_URL_NAME + '=' + window.encodeURIComponent(message)
    }
  }

  let clusterElement = document.getElementById(CLUSTER_HTML_ELEMENT_ID)
  if (!clusterElement || !(clusterElement instanceof HTMLInputElement)) {
    console.error(
      `Cannot find getElementById('${CLUSTER_HTML_ELEMENT_ID}') element`,
    )
  } else {
    const cluster = clusterElement.value
    if (cluster) {
      if (searchParams) {
        searchParams += '&'
      }
      searchParams +=
        CLUSTER_URL_NAME + '=' + window.encodeURIComponent(cluster)
    }
    window.history.replaceState(
      undefined,
      document.title,
      window.location.pathname + '?' + searchParams,
    )
  }

  let programIdElement = document.getElementById(PROGRAM_ID_HTML_ELEMENT_ID)
  if (!programIdElement || !(programIdElement instanceof HTMLInputElement)) {
    console.error(
      `Cannot find getElementById('${PROGRAM_ID_HTML_ELEMENT_ID}') element`,
    )
  } else {
    const programId = programIdElement.value
    if (programId) {
      if (searchParams) {
        searchParams += '&'
      }
      searchParams +=
        PROGRAM_ID_URL_NAME + '=' + window.encodeURIComponent(programId)
    }
    window.history.replaceState(
      undefined,
      document.title,
      window.location.pathname + '?' + searchParams,
    )
  }
}

function processInput(document: Document): {
  message: string
  cluster: string
} {
  const messageInput = document.getElementById(
    MESSAGE_HTML_ELEMENT_ID,
  ) as HTMLInputElement
  const message = messageInput.value
  const clusterInput = document.getElementById(
    CLUSTER_HTML_ELEMENT_ID,
  ) as HTMLInputElement
  const cluster = clusterInput.value || 'https://api.devnet.solana.com'
  console.log('cluster: ' + cluster)
  return { message, cluster }
}

function processOutput(document: Document, outMessage: string): void {
  const messageOutput = document.getElementById('messageOutput')
  if (!messageOutput) {
    doLogError("Internal error: 'messageOutput' element not found")
    return
  }
  messageOutput.innerHTML = outMessage
}

export async function deserializeTransaction(document: Document) {
  const { message, cluster } = processInput(document)
  const messageParsed = await parseAndDeserializeTransaction(
    message,
    cluster,
    output => processOutput(document, output),
  )
  processOutput(document, messageParsed)
}

export async function deserializeEvent(document: Document) {
  const { message: data, cluster } = processInput(document)
  const output = await parseAndDeserializeEvent(document, cluster, data, out =>
    processOutput(document, out),
  )
  processOutput(document, output)
}

// --------------- ALL WORK METHODS ----------------

/**
 * Kit's default transport adds a `solana-client` header, which RPCs allowing only
 * standard CORS headers reject in the browser preflight; this transport sends none.
 */
function createRpc(cluster: string): SolanaRpc | string {
  try {
    return createSolanaRpcFromTransport(
      createHttpTransportForSolanaRpc({ url: cluster }),
    )
  } catch (e) {
    return doLogError(
      'Failed to connect to cluster: ' + cluster,
      (e as Error).message,
    )
  }
}

async function parseAndDeserializeTransaction(
  data: string,
  cluster: string,
  onProgress: (output: string) => void,
): Promise<string> {
  let parsedData: DecodedTransaction | undefined = undefined
  if (!data || data.trim() === '') {
    return doLogError('<b style="color:red;">Transaction data is empty</b>')
  }

  const rpc = createRpc(cluster)
  if (typeof rpc === 'string') {
    return rpc
  }

  // Let's check if the input string is URI encoded, if so then decode it
  data = decodeIfUriEncoded(data).trim()

  // --- Is it base58 data, maybe a transaction signature?
  {
    let decoded: Uint8Array | undefined
    try {
      decoded = decode58(data)
      console.log('Decoded base58 length: ' + decoded.length)
    } catch (e) {
      console.log('Failed deserialize base58 data: ' + (e as Error).message)
    }
    if (decoded) {
      try {
        if (decoded.length === 64) {
          parsedData = await loadTransactionFromChain(rpc, data)
        }
      } catch (e) {
        console.log(
          'Failed to load/deserialize base58 data as transaction from chain: ' +
            (e as Error).message,
        )
      }
      try {
        if (!parsedData || !parsedData.instructions.length) {
          // maybe the base58 input is directly the transaction message
          parsedData = await decodeIfTransaction(decoded, rpc)
        }
      } catch (e) {
        console.log(
          'Failed deserialize base58 data as transaction message: ' +
            (e as Error).message,
        )
      }
    }
  }

  // --- Is it base64 transaction data?
  if (!parsedData || !parsedData.instructions.length) {
    try {
      const decoded = decode64(data)
      console.log('Decoded base64 length: ' + decoded.length)
      parsedData = await decodeIfTransaction(decoded, rpc)
    } catch (e) {
      console.log(
        'Failed deserialize base64 transaction message: ' +
          (e as Error).message,
      )
    }
  }

  // --- Is it borsh SPL Gov multisig transaction data?
  if (!parsedData || !parsedData.instructions.length) {
    try {
      const decoded = getInstructionDataFromBase64(data)
      parsedData = {
        txData: decoded,
        type: 'splgov',
        instructions: [toInstruction(decoded)],
      }
    } catch (e) {
      console.log(
        'Failed deserialize spl gov transaction: ' + (e as Error).message,
      )
    }
  }

  if (!parsedData) {
    return (
      '<b style="color:red;">Failed to deserialize provided data</b>' +
      `<p style='margin-left: 30px;'><code>${escapeHtml(data)}</code></p>`
    )
  }
  const context: TransactionContext = { ...parsedData, rpc }
  try {
    return await doLogTransactionContext(context, onProgress)
  } catch (e) {
    console.error(e)
    console.error(toYaml(context.txData))
    return doLogError(
      'Failed to process deserialized transaction data.',
      (e as Error).message,
    )
  }
}

async function parseAndDeserializeEvent(
  document: Document,
  cluster: string,
  data: string,
  onProgress: (output: string) => void,
): Promise<string> {
  const programIdInput = document.getElementById(PROGRAM_ID_HTML_ELEMENT_ID)
  if (!programIdInput || !(programIdInput instanceof HTMLInputElement)) {
    return doLogError(
      `Internal error: '${PROGRAM_ID_HTML_ELEMENT_ID}' element not found`,
    )
  }
  const programId = programIdInput.value.trim()
  if (!programId) {
    return doLogError('Program ID is required')
  }

  const rpc = createRpc(cluster)
  if (typeof rpc === 'string') {
    return rpc
  }

  const root = await getRootNode(new Map(), rpc, programId)
  const parsedLines: ParsedData[] = []
  for (let line of data.split('\n')) {
    line = line.trim()
    if (!line) {
      continue
    }
    const programDataIndex = line.indexOf('Program data:')
    if (line.includes('>') && programDataIndex < 0) {
      // line starting with '>' but not 'Program data:' - skip
      continue
    }
    if (programDataIndex >= 0) {
      line = line.substring(programDataIndex + 'Program data:'.length).trim()
    }
    let parsed: { name: string | undefined; data: unknown } | undefined
    try {
      console.log(`Parsing event data with Codama for program: ${programId}`)
      parsed = parseEvent(root, decode64(line))
    } catch (e) {
      console.error('Failed to parse event data', e)
    }

    if (parsed?.name === undefined) {
      const cpiEvent = parseAsTransactionCpiData(line)
      console.log(
        "Failed to get parsed event, let's check if the data could be Anchor CPI event",
        'data',
        cpiEvent,
      )
      if (cpiEvent) {
        try {
          parsed = parseEvent(root, cpiEvent)
        } catch (e) {
          console.error('Failed to parse Anchor CPI event data', e)
        }
      }
    }

    parsedLines.push({
      programId,
      program: PROGRAM_INFO_LOADING,
      name: parsed?.name,
      data: parsed?.data ?? 'Failed to load and parse',
    })
  }

  const render = () =>
    '<h4>Parsed:</h4>' +
    parsedLines
      .map(
        parsed => '<p><pre><code>' + toYamlHtml(parsed) + '</code></pre></p>',
      )
      .join('')
  onProgress(render())
  await attachProgramInfo(parsedLines, programInfoRpc(rpc))
  return render()
}

/**
 * Check the log data to be transaction Anchor CPI event:
 * Expected data format (just strange format of juggling with base64 and base58):
 *  < cpi event discriminator | event name discriminator | event data >
 * If matches cpi event discriminator
 * < event name | event data> bytes are returned
 * otherwise null is returned.
 */
function parseAsTransactionCpiData(log: string): Uint8Array | null {
  let encodedLog: Uint8Array
  try {
    // verification if log is transaction cpi data encoded with base58
    encodedLog = decode58(log)
  } catch (_e) {
    try {
      encodedLog = decode64(log)
    } catch (e) {
      console.error(
        'Failed to decode CPI log data either being base58 or base64',
        e,
      )
      return null
    }
  }
  const isCpiEvent =
    encodedLog.length > ANCHOR_EVENT_IX_TAG.length &&
    ANCHOR_EVENT_IX_TAG.every((byte, i) => encodedLog[i] === byte)
  // after CPI tag data follows in format of standard event
  return isCpiEvent ? encodedLog.subarray(ANCHOR_EVENT_IX_TAG.length) : null
}

function decodeIfUriEncoded(str: string): string {
  const uriEncodedPattern = /%[0-9A-Fa-f]{2}/g
  while (uriEncodedPattern.test(str)) {
    str = decodeURIComponent(str)
  }
  return str
}

function withoutLookupTables(ix: Instruction): ParsableInstruction {
  return {
    programAddress: ix.programAddress,
    accounts: (ix.accounts ?? []).map(({ address, role }) => ({
      address,
      role,
    })),
    data: ix.data ?? new Uint8Array(),
  }
}

function toDecodedTransaction(
  compiled: CompiledMessage,
  message: TransactionMessage,
  type: TransactionType,
): DecodedTransaction {
  return {
    txData: compiled,
    type,
    config: message.version === 1 ? message.config : undefined,
    instructions: message.instructions.map(withoutLookupTables),
    lookupInstructions: message.instructions,
  }
}

/**
 * Decodes the whole input, failing on trailing bytes, so other formats get their turn.
 */
function decodeExactly<T>(
  decoder: {
    read: (bytes: ReadonlyUint8Array, offset: number) => [T, number]
  },
  bytes: ReadonlyUint8Array,
): T {
  const [value, offset] = decoder.read(bytes, 0)
  if (offset !== bytes.length) {
    throw new Error(`${bytes.length - offset} trailing bytes`)
  }
  return value
}

const MESSAGE_DECODERS: [string, (data: Uint8Array) => CompiledMessage][] = [
  [
    'transaction',
    data =>
      decodeExactly(
        getCompiledTransactionMessageDecoder(),
        decodeExactly(getTransactionDecoder(), data).messageBytes,
      ),
  ],
  [
    'transaction message',
    data => decodeExactly(getCompiledTransactionMessageDecoder(), data),
  ],
]

async function decodeIfTransaction(
  data: Uint8Array,
  rpc: SolanaRpc,
): Promise<DecodedTransaction> {
  for (const [kind, decode] of MESSAGE_DECODERS) {
    let compiled: CompiledMessage
    try {
      compiled = decode(data)
    } catch (e) {
      console.log(`Not a ${kind}: ` + (e as Error).message)
      continue
    }
    const message = await decompileTransactionMessageFetchingLookupTables(
      compiled,
      rpc,
    )
    if (message.instructions.length === 0) {
      console.log(`No instructions found in ${kind}`)
      continue
    }
    return toDecodedTransaction(
      compiled,
      message,
      message.version === 'legacy' ? 'legacy' : `v${message.version}`,
    )
  }
  throw new Error('Data is not a valid transaction message')
}

type LoadedAddresses = {
  readonly writable: readonly Address[]
  readonly readonly: readonly Address[]
}

/**
 * Lookup table contents rebuilt from the addresses the transaction loaded, as the tables
 * may have changed or been closed since.
 */
function lookupTablesFromLoaded(
  compiled: CompiledMessage,
  loaded: LoadedAddresses,
): AddressesByLookupTableAddress {
  const tables: AddressesByLookupTableAddress = {}
  if (compiled.version !== 0) {
    return tables
  }
  let writable = 0
  let readonly = 0
  for (const lookup of compiled.addressTableLookups ?? []) {
    const table: Address[] = (tables[lookup.lookupTableAddress] ??= [])
    for (const index of lookup.writableIndexes) {
      table[index] = loaded.writable[writable++]
    }
    for (const index of lookup.readonlyIndexes) {
      table[index] = loaded.readonly[readonly++]
    }
  }
  return tables
}

/**
 * Account list the compiled instructions index into: static accounts, then loaded writable and readonly.
 */
function transactionAccounts(
  compiled: CompiledMessage,
  loaded: LoadedAddresses,
): AccountMeta[] {
  const {
    numSignerAccounts,
    numReadonlySignerAccounts,
    numReadonlyNonSignerAccounts,
  } = compiled.header
  const count = compiled.staticAccounts.length
  const staticAccounts = compiled.staticAccounts.map((address, i) => {
    const signer = i < numSignerAccounts
    const writable = signer
      ? i < numSignerAccounts - numReadonlySignerAccounts
      : i < count - numReadonlyNonSignerAccounts
    const role = signer
      ? writable
        ? AccountRole.WRITABLE_SIGNER
        : AccountRole.READONLY_SIGNER
      : writable
        ? AccountRole.WRITABLE
        : AccountRole.READONLY
    return { address, role }
  })
  return [
    ...staticAccounts,
    ...loaded.writable.map(address => ({
      address,
      role: AccountRole.WRITABLE,
    })),
    ...loaded.readonly.map(address => ({
      address,
      role: AccountRole.READONLY,
    })),
  ]
}

async function loadTransactionFromChain(
  rpc: SolanaRpc,
  txSignature: string,
): Promise<DecodedTransaction | undefined> {
  const response = await rpc
    .getTransaction(signature(txSignature), {
      commitment: COMMITMENT,
      encoding: 'base64',
      maxSupportedTransactionVersion: 1,
    })
    .send()
  if (!response) {
    return undefined
  }
  const [compiled] = MESSAGE_DECODERS.map(([, decode]) => decode)
  const message = compiled(decode64(response.transaction[0]))
  const loaded = response.meta?.loadedAddresses ?? {
    writable: [],
    readonly: [],
  }
  const decompiled = decompileTransactionMessage(message, {
    addressesByLookupTableAddress: lookupTablesFromLoaded(message, loaded),
  })
  const accounts = transactionAccounts(message, loaded)
  const innerInstructions = (response.meta?.innerInstructions ?? []).map(
    (group): InnerInstructionGroup => ({
      index: group.index,
      instructions: group.instructions.map(ix => ({
        programAddress: accounts[ix.programIdIndex].address,
        accounts: ix.accounts.map(i => accounts[i]),
        data: base58Bytes.encode(ix.data),
      })),
    }),
  )
  return {
    ...toDecodedTransaction(message, decompiled, 'from-chain'),
    innerInstructions,
    logMessages: response.meta?.logMessages ?? undefined,
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function doLogError(message: string, whatever?: string): string {
  let errOutput = '<b style="color:red;">' + message + '</b>'
  if (whatever) {
    errOutput += `<p style='margin-left: 30px;'><code>${escapeHtml(whatever)}</code></p>`
  }
  return errOutput
}

function toYaml(value: unknown): string {
  return YAML.stringify(value, replacer, {
    aliasDuplicateObjects: false,
  }).trimEnd()
}

function toYamlHtml(value: unknown): string {
  return escapeHtml(toYaml(value))
}

function buildLegacyMessage(
  instructions: ParsableInstruction[],
  latestBlockhash: LatestBlockhash,
) {
  return pipe(
    createTransactionMessage({ version: 'legacy' }),
    m => setTransactionMessageFeePayer(RANDOM_FEE_PAYER, m),
    m => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    m => appendTransactionMessageInstructions(instructions, m),
  )
}

function buildV0Message(
  instructions: readonly Instruction[],
  latestBlockhash: LatestBlockhash,
) {
  return pipe(
    createTransactionMessage({ version: 0 }),
    m => setTransactionMessageFeePayer(RANDOM_FEE_PAYER, m),
    m => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    m => appendTransactionMessageInstructions(instructions, m),
  )
}

async function simulateForContext(
  context: TransactionContext,
  latestBlockhash: LatestBlockhash,
): Promise<readonly string[] | undefined> {
  try {
    const transaction = compileTransaction(
      buildV0Message(
        context.lookupInstructions ?? context.instructions,
        latestBlockhash,
      ),
    )
    const result = await context.rpc
      .simulateTransaction(getBase64EncodedWireTransaction(transaction), {
        commitment: COMMITMENT,
        encoding: 'base64',
        sigVerify: false,
        replaceRecentBlockhash: true,
      })
      .send()
    if (result.value.err) {
      console.warn('Simulation error:', result.value.err)
    }
    return result.value.logs ?? undefined
  } catch (e) {
    console.warn('Simulation failed:', (e as Error).message)
    return undefined
  }
}

async function doLogTransactionContext(
  context: TransactionContext,
  onProgress: (output: string) => void,
): Promise<string> {
  console.log('Transaction type: ' + context.type)
  const { value: latestBlockhash } = await context.rpc
    .getLatestBlockhash({ commitment: COMMITMENT })
    .send()
  const { legacyBase64, version0Base64, version0Base58 } =
    asDumpTransactionMessage(context.instructions, latestBlockhash)

  let output = ''
  // --- LEGACY BASE 64
  output +=
    '<h4>solana base64 dump-transaction-message for legacy inspector: ' +
    getHref('https://anchor.so/tx/inspector', legacyBase64) +
    ', ' +
    getHref('https://tribeca.so/tx/inspector', legacyBase64) +
    '</h4>'
  output += '<p><code>' + legacyBase64 + '</code></p>'
  // --- VERSION 0 BASE 64
  output +=
    '<h4>solana base64 dump-transaction-message for version0 inspector: ' +
    getHref('https://explorer.solana.com/tx/inspector', version0Base64) +
    ', ' +
    getHref('https://solana.fm/inspector', version0Base64) +
    '</h4>'
  output += '<p><code>' + version0Base64 + '</code></p>'
  // --- VERSION 0 BASE 58
  output += '<h4>solana base58 dump-transaction-message:</h4> '
  output += '<p><code>' + version0Base58 + '</code></p>'
  // --- SPL GOV BASE 64
  output +=
    '<h4>solana base64 dump-transaction-instruction-messages for spl-gov:</h4>'
  for (const ix of context.instructions) {
    output += '<p><code>' + serializeInstructionToBase64(ix) + '</code></p>'
  }
  if (context.config) {
    output += '<h4>Transaction config (v1 message, SIMD-0385):</h4>'
    output +=
      '<p><pre><code>' + toYamlHtml(context.config) + '</code></pre></p>'
  }
  output += `<h4>Transaction ${context.type} (YAML format):</h4>`
  output += '<p><pre><code>' + toYamlHtml(context.txData) + '</code></pre></p>'

  // For non-chain paths, try simulation to get logs
  if (context.type !== 'from-chain' && !context.logMessages) {
    context.logMessages = await simulateForContext(context, latestBlockhash)
  }

  const parsed = await parseTransactionInstructions(context)
  let logs = ''
  if (context.logMessages && context.logMessages.length > 0) {
    logs +=
      '<h4>Logs:</h4>' +
      '<p><pre><code>' +
      escapeHtml(context.logMessages.join('\n')) +
      '</code></pre></p>'
  }
  const render = () =>
    output +
    '<h4>Parsed:</h4>' +
    '<p><pre><code>' +
    toYamlHtml(parsed) +
    '</code></pre></p>' +
    logs

  onProgress(render())
  await attachProgramInfo(
    [...parsed, ...parsed.flatMap(ix => ix.innerInstructions ?? [])],
    programInfoRpc(context.rpc),
  )
  return render()
}

async function attachProgramInfo(
  parsed: ParsedData[],
  rpc: ProgramInfoRpc,
): Promise<void> {
  const infos = await getProgramInfos(
    rpc,
    parsed.map(item => item.programId),
    AbortSignal.timeout(PROGRAM_INFO_DEADLINE_MS),
  )
  for (const item of parsed) {
    item.program = infos.get(item.programId) ?? PROGRAM_INFO_UNAVAILABLE
  }
}

function getHref(hostname: string, message: string) {
  return `<a style="font-size: 80%;" target="_blank" href="${hostname}?message=${encodeURIComponent(message)}">${hostname}</a>`
}

/**
 * Helper function to print instruction in base64 format
 * that's not for SPL Gov multisig(!) but it can be used to get the txn parsed
 * by the Solana transaction inspector
 */
export function asDumpTransactionMessage(
  instructions: ParsableInstruction[],
  latestBlockhash: LatestBlockhash,
): {
  legacyBase64: string
  version0Base64: string
  version0Base58: string
} {
  const encoder = getCompiledTransactionMessageEncoder()
  // usable at https://anchor.so/tx/inspector or https://tribeca.so/tx/inspector
  const legacyBytes = encoder.encode(
    compileTransactionMessage(
      buildLegacyMessage(instructions, latestBlockhash),
    ),
  )
  // usable at https://explorer.solana.com/tx/inspector
  const version0Bytes = encoder.encode(
    compileTransactionMessage(buildV0Message(instructions, latestBlockhash)),
  )
  return {
    legacyBase64: base64String.decode(legacyBytes),
    version0Base64: base64String.decode(version0Bytes),
    version0Base58: base58String.decode(version0Bytes),
  }
}

function toParsedData(
  ix: ParsableInstruction,
  root: Parameters<typeof parseOneInstruction>[1],
): ParsedData {
  const { name, data, accounts } = parseOneInstruction(ix, root)
  return {
    programId: ix.programAddress,
    program: PROGRAM_INFO_LOADING,
    name,
    data,
    accounts,
  }
}

export async function parseTransactionInstructions(
  context: TransactionContext,
): Promise<ParsedTransactionData[]> {
  const result: ParsedTransactionData[] = []
  const idlCache: IdlCache = new Map()
  const rootOf = (ix: ParsableInstruction) =>
    getRootNode(idlCache, context.rpc, ix.programAddress)

  for (const [i, ix] of context.instructions.entries()) {
    const parsed = toParsedData(ix, await rootOf(ix))
    // Parse inner CPI instructions for this top-level instruction
    const innerGroup = context.innerInstructions?.find(g => g.index === i)
    let innerInstructions: ParsedData[] | undefined = undefined
    if (innerGroup && innerGroup.instructions.length > 0) {
      innerInstructions = []
      for (const innerIx of innerGroup.instructions) {
        innerInstructions.push(toParsedData(innerIx, await rootOf(innerIx)))
      }
    }
    const { programId, program, ...rest } = parsed
    result.push({
      programId,
      program,
      ixNumber: i + 1,
      ...rest,
      innerInstructions,
    })
  }
  return result
}

function asCodamaOption(
  value: unknown,
): { some: boolean; value?: unknown } | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }
  const record = value as Record<string, unknown>
  const kind = record['__option']
  return kind === 'Some' || kind === 'None'
    ? { some: kind === 'Some', value: record.value }
    : undefined
}

const CODAMA_BYTES_ENCODINGS: unknown[] = ['base16', 'base58', 'base64', 'utf8']

/**
 * Helper function to print better in YAML.
 */
export function replacer(key: unknown, value: unknown): unknown {
  if (typeof value === 'bigint') {
    return value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER
      ? Number(value)
      : value.toString()
  }
  const option = asCodamaOption(value)
  if (option) {
    // Codama option: None -> null, Some(x) -> x
    return option.some ? option.value : null
  }
  if (
    typeof key === 'string' &&
    key.startsWith('reserved') &&
    Array.isArray(value)
  ) {
    return [value.length]
  }
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    CODAMA_BYTES_ENCODINGS.includes(value[0]) &&
    typeof value[1] === 'string'
  ) {
    // Codama bytes value: [encoding, data]
    return value[1]
  }
  if (value instanceof Uint8Array) {
    return base64String.decode(value)
  }
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(item => typeof item === 'number')
  ) {
    return base64String.decode(Uint8Array.from(value))
  }
  return value
}

function decode64(data: string): Uint8Array {
  return new Uint8Array(base64Bytes.encode(data))
}

function decode58(data: string): Uint8Array {
  return new Uint8Array(base58Bytes.encode(data))
}
