# Kiểm kê port — sinh tự động bởi `scripts/audit-ports.mjs`

> Nguồn: `/home/quangtynu/Qcoder/pi-our-free-model/vendor/dsh-our-free-model`. Chạy `node scripts/audit-ports.mjs [--verbose]` để tạo lại.
> Con số này trả lời "có tên không", không trả lời "đúng hành vi không".

- File code: **672**
- Đã map: **640** · thiếu: **0**
- Export quét: **1973** · không thấy ở đâu: **0**
- File đã map nhưng có drift: **75**

## 1. File chưa có
(không)

## 2. Export không xuất hiện trong toàn bộ bản port
(không)

## 3. Definition thiếu trong đúng cụm file port
- `adapter/dsh-llm.d.ts` → `packages/standalone/frontend/types.ts`: attributionHeaders
- `client.js` → `packages/console`: ToggleRow, SPONSOR_CARD_URL, SPONSOR_LOGO, levelName, CAPABILITY_TAGS, capabilityTags, perfFigures, toggleModel, laneNote, EAC_LOGIN_KEY, raf, LEDGER_EMPTY, ttftSum, pslot, aslot, byModel, AGG_AUTH, SAVER_LEVEL, LANE_LABEL, AGG_UNUSABLE, parseModelIds, miniBtn, clearKey, fileRef, readEpoch, clearCredentials, sameWindow, strategyLabels, osEnabled
- `index.js` → `packages/provider/index.ts`: readPackageVersion, distributionOf, fetchPoolSnapshot, eacAuthStatus, pushUpdate, settleOutletWatch, syncForwardOnce, syncRelay, syncRelayOnce, chanRelayKey, rotateChanRelayKey, chanGatewayTarget, syncChanRelay, syncChanRelayOnce, chanRelayStatus, measureGatewayLatency, readOutletStatus, syncFreeLaneProxies, syncEgressOnce, scheduleOutletRestart, reloadFromDisk, syncWatcher, eventsRoute, helloPayload, sanitizeSettings, imageResolver, perfSnapshot, ackedSet, publicTokenSaver, publicAggregate, publicProviderRegistry, publicLocalOptimize, optimizeConfig, clientSnippets, publicCombo, publicSettings, buildSummary, PKG_URL, PKG_DIR, ENTRY_URL, MANAGED_MESSAGE, pendingUpgrade, forwardError, forwardNotice, outletRelay, outletError, outletNode, profileNameOf, sealedCredentialOf, POOL_STALE_MS, gatewayRoot, eacAuthCache, eacAuthRootOf, eacLoginPoller, MANAGED_FEED_VIEW, refreshUpdatePush, runForwarded, forwardSyncInFlight, relaySyncInFlight, currentLan, settledForward, chanRelay, chanRelayError, chanRelaySyncInFlight, targetNow, latencyMeasureInFlight, outletSyncInFlight, outletFingerprint, OUTLET_STABLE_MS, outletUpSince, outletRestartAttempts, outletRestartTimer, safeReload, fenceConnection, channelPack, logAdmissionRejection, egressWarned, rawProxies, MAX_IMAGE_BYTES, hostPath, POOL_REASONS, PERF_FRESH_MS, perfCache, perfPending, markerAt, apiPrefix, pluginAsset, upstreamPath, egressPatch, MAX_API_BODY_BYTES, OPTIMIZATION_KINDS, publicView, lanAddress, shownKey, shownLanKey, bunReady
- `packages/standalone/channels/business.mjs` → `packages/standalone/channels/business.mjs`: freeString
- `packages/standalone/channels/worker.mjs` → `packages/standalone/channels/worker.ts`: friendlyModelId, modelAliases, clean, idx, aliases, unavailable, alias, key, aliasesByModel, baseRow, incomingModel
- `packages/standalone/management.mjs` → `packages/standalone/management.ts`: validateFreeLane, outletMask, touchSession, routableRows, routableIds, pluginAssetPath, pluginPageAsset, pluginBase
- `packages/standalone/service.mjs` → `packages/standalone/service.ts`: applyFreeLaneExits, completeCatalog, completeState, routableRows, publicRows, coreRoutable, coreMembership
- `packages/standalone/web/app.js` → `packages/standalone/web/app.js`: K5
- `scripts/build-legacy-payload.mjs` → `scripts/build-legacy-payload.mjs`: exportedNames, bundleToFile, o2aInlineAssets, keepParentExternals, source, names, segment, aliased, barrel, built, o2aModules, seenExports, o2aSpecs, coreSpecs, manifestFiles, countFiles, absolute, plainFiles, partSlots, partBudget, mod, gzipAsync
- `scripts/build-magpie-engine.mjs` → `scripts/build-magpie-engine.mjs`: patchDir, patches, patchDigests
- `scripts/build-manifest.mjs` → `scripts/build-manifest.mjs`: desktopRoot, standaloneRoot, versionOf, standaloneLock, releaseVersions, lock
- `scripts/build-standalone-channels.mjs` → `scripts/build-standalone-channels.mjs`: qoderWasmPaths, qoderWasmPath
- `scripts/pack-standalone.mjs` → `scripts/pack-standalone.mjs`: sourceFiles
- `src/aggregate.js` → `packages/core/aggregate.ts`: refusalTexts, emittedRefusals, emitRefusal
- `src/catalog.js` → `packages/core/catalog.ts`: terminalFreeName, catalogFamilyKey, localCapabilitiesFor, FAMILY_ALIASES, strippedTerminal, fromWire
- `src/chan-relay.js` → `packages/core/chan-relay.ts`: shouldFoldRequest, RequestBodyTooLargeError, RELAY_BODY_LIMIT, bodyLimit
- `src/core/runtime.js` → `packages/core/runtime.ts`: laneWindowFor, laneRow, setLaneState, recordPassiveResult, noteFreeLaneOutcome, settingsSnapshot, LISTING_MIN_INTERVAL_MS, lastListingAt, forwardSettings, visibilityIndex
- `src/core.js` → `packages/core/runtime.ts`: laneWindowFor, laneRow, setLaneState, recordPassiveResult, noteFreeLaneOutcome, settingsSnapshot, LISTING_MIN_INTERVAL_MS, lastListingAt, forwardSettings, visibilityIndex
- `src/eac.js` → `packages/core/eac.ts`: eacTrustCa, EAC_ROOT_CA_PEM, EAC_ROOT_CA_FINGERPRINT256
- `src/egress.js` → `packages/gateway/egress.ts, packages/core/egress-probe.ts`: outletAuth
- `src/feed.js` → `packages/core/feed.ts`: feedbackCall, URGENT_TRUST_MS, FEEDBACK_DEFAULT_BASE, FEEDBACK_MAX_TITLE, FEEDBACK_MAX_DETAIL, FEEDBACK_KINDS, feedbackFail
- `src/forward.js` → `packages/gateway/forward-server.ts`: forwardedArgs, recordForwardedArgs, namedEarlier, emitToolFrame, toolArgsTruncated, emitAction, actualArgsCut, wireOutcome
- `src/gateway-keys.js` → `packages/gateway/store.ts`: fail, isRecord, normalizeLabel, normalizeScopes, normalizeModels, normalizeCreatedAt, normalizeRecords, metadataOf, tokenDigest, validToken, validateCreateInput, createGatewayKey, listGatewayKeys, revokeGatewayKey, authenticateGatewayKey, gatewayKeyAllows, GATEWAY_KEY_SCOPES, MAX_GATEWAY_KEYS, MAX_GATEWAY_KEY_MODELS, MAX_GATEWAY_KEY_LABEL_LENGTH, SCOPE_SET, SCOPE_INDEX, TOKEN_PREFIX, TOKEN_RANDOM_LENGTH, PREFIX_LENGTH, ID_RE, DIGEST_RE, MODEL_RE, ownKeys, sameKeys, actual, sorted, seen, prefixes, digests, allowedKeys, normalized, createdAt, supplied, matched, expected, equal
- `src/http.js` → `packages/gateway/server.ts`: deadlineFor, headRead, statusCarriesNoVerdict, completeData, valueText
- `src/kilo.js` → `packages/core/kilo.ts`: listingETag, rawMeta, rawDetail, providerName, providerSuffix
- `src/local-optimize.js` → `packages/gateway/optimize.ts`: splitCommandWords, commandStart, executableName, readFacts, asksForTitle, asksForFilepaths, SUBCOMMAND_TAKING, FILE_READERS, GREP_VALUE_FLAGS, GREP_PATTERN_FLAGS, BLANK, patternGiven, systemTexts, topLevel, conversational, suggestionMarked, DETECTORS
- `src/magpie-engine.js` → `packages/core/magpie-engine.ts`: engineAppearanceBridge, gatewayURL, runController, webPort, ownedID, webKey, agentRoaming, previousRevision, spawnFailed, nominated
- `src/o2a/gateway-body.js` → `packages/core/o2a/gateway-body.ts`: options
- `src/o2a/headers.js` → `packages/core/o2a/headers.ts`: entropy
- `src/o2a/identity.js` → `packages/core/o2a/identity.ts`: encodePhaseField, encodeFixedBase62, mintSessionIdentifier, FIELD_BITS, FIELD_MASK, COUNTER_ONE, PAYLOAD_OFFSET, PAYLOAD_BYTES, PAYLOAD_CHARS, MS_PER_DAY, processSalt, stored, period, stamp, field, text, payload
- `src/o2a/official-prompt.js` → `packages/core/o2a/official-prompt.ts`: TOOL_GUIDANCE, declared, lines, id, result, prepend, key
- `src/o2a/official-tools.js` → `packages/core/o2a/official-tools.ts`: SHELL_OS, SHELL_NAME, fn
- `src/o2a/tool-renames.js` → `packages/core/o2a/tool-renames.ts`: isWireToolName, LEGACY_CLIENT_TOOL_PREFIXES, DIGEST_HEX, COUNTER_SUFFIX, split, allHex, issued, OFFICIAL_BY_SPELLING, drifted, namespace, bare, lower
- `src/o2a/toolshape.js` → `packages/core/o2a/toolshape.ts`: deLiteralize, carriesOfficialDefinition, withWireName, withDeLiteralizedDescription, declarationsFromLegacyFunctions, assignWireName, remapToolReferences, carriesContent, servedName, rewriteFlatRecord, rewriteChatRecord, rewriteClaudeRecord, dropUnservedHistory, shapeToolSurface, SHAPED, wrapper, rendered, target, schema, targetSchema, canonical, existing, minted, nested, mapped, blocks, records, ctx, rewrite, preserved, state, officialName, unique, seenWire
- `src/o2a.js` → `packages/core/o2a.ts`: description2
- `src/recovery.js` → `packages/gateway/recovery.ts`: OMITTED
- `src/route/classify.js` → `packages/gateway/classify.ts`: selectedVerdict, accountAuth, accountPermission, accountRate, providerCapacity, missingModel, transientServer, textRules, statusRules, requestError
- `src/store.js` → `packages/gateway/store.ts`: storedIds, familyKeys, hiddenIdsByFamily
- `src/stream.js` → `packages/core/stream.ts`: cut, tail
- `src/subscription-completion.js` → `packages/core/subscription-completion.ts`: IDENTITY_KEYS
- `src/token-saver/compact/autodetect.js` → `packages/core/token-saver/autodetect.ts`: profileBlob, sampleHits, reachesTruncationThreshold, OPENING_SIGNALS, LISTING_ROW, PORCELAIN_ROW, PATH_ROW, PHASE_TWO_SAMPLE, paths, listings, sampled, trimmed, numericLine, hasPath, count, position
- `src/token-saver/compact/filters/buildOutput.js` → `packages/core/token-saver/filters/buildOutput.ts`: SUMMARY_ROW, ERROR_ROW, DEPRECATION_ROW, WARNING_ROW, DIAGNOSTIC_START, WARNING_DIAGNOSTIC_START, DIAGNOSTIC_CONTINUATION, COMPILING_ROW, DOWNLOAD_ROW, DEPRECATION_SAMPLES, WARNING_SAMPLES, summaries, warningCount, deprecationCount, compiled, downloaded, inDiagnostic, offset, newline, end, row, text, head, result, append
- `src/token-saver/compact/filters/dedupLog.js` → `packages/core/token-saver/filters/dedupLog.ts`: output, duplicates, previousWasBlank, offset, newline, row
- `src/token-saver/compact/filters/find.js` → `packages/core/token-saver/filters/find.ts`: groups, start, newline, end, separator, group, directories
- `src/token-saver/compact/filters/gitDiff.js` → `packages/core/token-saver/filters/gitDiff.ts`: FILE_BOUNDARY, HUNK_BOUNDARY, TRUNCATION_NOTE, PATH_MARKER, omitted, flushOmitted, flushCounts, offset, newline, end, row, isAddition, isDeletion
- `src/token-saver/compact/filters/gitLog.js` → `packages/core/token-saver/filters/gitLog.ts`: COMMIT_LINE, HEADER_LINE, INDENTED_LINE, DIFFSTAT_LINE, GRAPH_ONLY, GRAPH_SUBJECT, offset, newline, row
- `src/token-saver/compact/filters/gitStatus.js` → `packages/core/token-saver/filters/gitStatus.ts`: PORCELAIN_ROW, LONG_FORM_ROW, STAGED_LETTERS, STAGED, MODIFIED, UNTRACKED, SECTIONS, samples, offset, newline, end, row, heading, detail, count
- `src/token-saver/compact/filters/grep.js` → `packages/core/token-saver/filters/grep.ts`: LINE_NUMBER, offset, newline, end, row, hit, group
- `src/token-saver/compact/filters/ls.js` → `packages/core/token-saver/filters/ls.ts`: NOISE, DATE_COLUMN, directoryRows, fileRows, directoryCount, fileCount, extensions, offset, newline, ranked, labels
- `src/token-saver/compact/filters/searchList.js` → `packages/core/token-saver/filters/searchList.ts`: headerEnd, groups, offset, newline, end, row, group, output
- `src/token-saver/compact/filters/smartTruncate.js` → `packages/core/token-saver/filters/smartTruncate.ts`: truncateWindow, headEnd, position, tailStart, removed
- `src/token-saver/compact/filters/tree.js` → `packages/core/token-saver/filters/tree.ts`: retained, seen, lastContentIndex, offset, newline, end, row, hasContent, isSummary
- `src/token-saver/compact/hitLine.js` → `packages/core/token-saver/hitLine.ts`: DRIVE_PREFIX, LINE_NUMBER, skip, fileEnd, lineEnd, offset, newline, end
- `src/token-saver/compact/index.js` → `packages/core/token-saver/index.ts`: compactField, walkKiro, percentage, prefix
- `src/token-saver/compact/registry.js` → `packages/core/token-saver/registry.ts`: ALL, byName
- `src/token-saver/inject.js` → `packages/core/token-saver/inject.ts`: stripContent, stripRows, result, value, position
- `src/token-saver/prompts.js` → `packages/core/token-saver/prompts.ts`: answerBoundary, answerLevels, codeBoundary, codeLevels
- `src/token-saver.js` → `packages/core/token-saver`: LINE_NUMBER2, PORCELAIN_ROW2
- `src/updater.js` → `packages/core/updater.ts`: proxyPrefix
- `src/upstream.js` → `packages/core/upstream.ts`: declaredToolName
- `vendor/channel-pack/src/index.ts` → `vendor/channel-pack/src/index.ts`: waitMs, quotaMarker
- `vendor/channel-pack/src/lobsterai-adapter.ts` → `vendor/channel-pack/src/lobsterai-adapter.ts`: resetAtMs, when, suspendedUntil, suspendedResetAtMs
- `vendor/channel-pack/src/lobsterai-errors.ts` → `vendor/channel-pack/src/lobsterai-errors.ts`: isLobsteraiSuspendedNotice, parseLobsteraiSuspendedResetAt, LOBSTERAI_SUSPENDED_SUBJECT, LOBSTERAI_SUSPENDED_RESUME_PATTERN, match, parsed
- `vendor/channel-pack/src/loomy-adapter.ts` → `vendor/channel-pack/src/loomy-adapter.ts`: PROBE_DEFERRAL_MS, key, refreshed
- `vendor/channel-pack/src/loomy-auth.ts` → `vendor/channel-pack/src/loomy-auth.ts`: waitForProbeRetry, LoomyProbeUnavailableError, LOOMY_PROBE_RETRY_DELAYS_MS, LOOMY_PROBE_TIMEOUT_MS, LOOMY_PROBE_RETRY_MAX_MS, onAbort, timer, attempts, lastReason, delayMs, outcome, waitMs, timeoutSignal, probeSignal, transientStatus, retryAfterMs, parsedBody, contentType
- `vendor/channel-pack/src/model-queue.ts` → `vendor/channel-pack/src/model-queue.ts`: hasPricingHint, hasPricingHintText
- `vendor/channel-pack/src/openai-gateway/responses.ts` → `vendor/channel-pack/src/openai-gateway/responses.ts`: hasTools
- `vendor/channel-pack/src/qoder-wasm.ts` → `vendor/channel-pack/src/qoder-wasm.ts`: withStrings, outPtr, outLen
- `vendor/channel-pack/src/raccoon-adapter.ts` → `vendor/channel-pack/src/raccoon-adapter.ts`: rateLimitCooldownFromHeaders, rateLimitCooldownFromError, RATE_LIMIT_DEFAULT_COOLDOWN_MS, RATE_LIMIT_MAX_COOLDOWN_MS, parsed, requested, retryAfterMs
- `vendor/channel-pack/src/retry-after.ts` → `vendor/channel-pack/src/retry-after.ts`: text
- `vendor/channel-pack/src/sse.ts` → `vendor/channel-pack/src/sse.ts`: hitRatio, totalChars, distinctChars, charRatio
- `vendor/channel-pack/src/trae-adapter.ts` → `vendor/channel-pack/src/trae-adapter.ts`: isCompleteJsonObject, eofReached, isEofTail, rawEvent, rawData, truncatedStream
- `worker/gateway-node.mjs` → `packages/worker/node-host.ts`: freshIpRow, DASHBOARD_HTML, ENTRY_JS
- `worker/worker.js` → `packages/worker/worker.js`: expectedMessage

