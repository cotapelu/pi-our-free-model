# Kiểm kê port — sinh tự động bởi `scripts/audit-ports.mjs`

> Nguồn: `/home/quangtynu/Qcoder/pi-our-free-model/dsh-our-free-model`. Chạy `node scripts/audit-ports.mjs [--verbose]` để tạo lại.
> Con số này trả lời "có tên không", không trả lời "đúng hành vi không".

- File code: **672**
- Đã map: **640** · thiếu: **0**
- Export quét: **1973** · không thấy ở đâu: **1**
- File đã map nhưng có drift: **93**

## 1. File chưa có
(không)

## 2. Export không xuất hiện trong toàn bộ bản port
- `upstreamCapabilities` — src/catalog.js

## 3. Definition thiếu trong đúng cụm file port
- `adapter/dsh-llm.d.ts` → `packages/standalone/frontend/types.ts`: attributionHeaders
- `client.js` → `packages/console`: balanceText, usePerfFigures, PerfCharts, usePerfSeries, PerfTrendChart, perfTone, niceCeil, formatLatency, formatSpeed, isFreePoolModel, LaneExits, ToggleRow, SubscriptionWindow, LaneLockBanner, SPONSOR_CARD_URL, SPONSOR_LOGO, levelName, CAPABILITY_TAGS, capabilityTags, tickLabel, hourLabel, magnitude, perfFigures, toggleModel, laneNote, EAC_LOGIN_KEY, clearAll, raf, LEDGER_EMPTY, ttftSum, pslot, aslot, byModel, AGG_AUTH, SAVER_LEVEL, LANE_LABEL, AGG_UNUSABLE, parseModelIds, miniBtn, clearKey, fileRef, readEpoch, clearCredentials, sameWindow, strategyLabels, osEnabled
- `index.js` → `packages/provider/index.ts`: readPackageVersion, distributionOf, fetchPoolSnapshot, eacAuthStatus, pushUpdate, settleOutletWatch, syncForwardOnce, syncRelay, syncRelayOnce, chanRelayKey, rotateChanRelayKey, chanGatewayTarget, syncChanRelay, syncChanRelayOnce, chanRelayStatus, measureGatewayLatency, readOutletStatus, syncFreeLaneProxies, syncEgressOnce, scheduleOutletRestart, reloadFromDisk, syncWatcher, eventsRoute, helloPayload, sanitizeSettings, imageResolver, perfSnapshot, ackedSet, publicTokenSaver, publicAggregate, publicProviderRegistry, publicLocalOptimize, optimizeConfig, clientSnippets, publicCombo, publicSettings, buildSummary, PKG_URL, PKG_DIR, ENTRY_URL, MANAGED_MESSAGE, packageVersion, pendingUpgrade, forwardError, forwardNotice, outletRelay, outletError, outletNode, profileNameOf, sealedCredentialOf, POOL_STALE_MS, gatewayRoot, eacAuthCache, eacAuthRootOf, eacLoginPoller, MANAGED_FEED_VIEW, refreshUpdatePush, runForwarded, forwardSyncInFlight, relaySyncInFlight, currentLan, settledForward, chanRelay, chanRelayError, chanRelaySyncInFlight, targetNow, latencyMeasureInFlight, outletSyncInFlight, outletFingerprint, OUTLET_STABLE_MS, outletUpSince, outletRestartAttempts, outletRestartTimer, safeReload, fenceConnection, channelPack, logAdmissionRejection, egressWarned, rawProxies, MAX_IMAGE_BYTES, hostPath, POOL_REASONS, PERF_FRESH_MS, perfCache, perfPending, markerAt, apiPrefix, pluginAsset, upstreamPath, egressPatch, MAX_API_BODY_BYTES, OPTIMIZATION_KINDS, publicView, lanAddress, shownKey, shownLanKey, bunReady
- `packages/standalone/channels/business.mjs` → `packages/standalone/channels/business.mjs`: freeString
- `packages/standalone/channels/worker.mjs` → `packages/standalone/channels/worker.ts`: friendlyModelId, modelAliases, clean, idx, aliases, unavailable, alias, key, aliasesByModel, baseRow, incomingModel
- `packages/standalone/frontend/agents.tsx` → `packages/standalone/frontend/agents.tsx`: attached, toggle, clientReveal, accountReveal
- `packages/standalone/frontend/app.tsx` → `packages/standalone/frontend/app.tsx`: pluginPages, pageIds, pluginPage
- `packages/standalone/frontend/components/overview.tsx` → `packages/standalone/frontend/components/overview.tsx`: sparkGeometry, MetricCard, points, x, y, tilt, spot, attach, spark, totalTokens, recovered, tokens, reveal, quickTilt, quickSpot, attachQuick
- `packages/standalone/frontend/components/shell.tsx` → `packages/standalone/frontend/components/shell.tsx`: pageIdsFor, MotionToggle, pageLabel, FEEDBACK_ENABLED, pageIcon, navRef, scroll, active, navRect, activeRect, delta, timer
- `packages/standalone/frontend/library.tsx` → `packages/standalone/frontend/library.tsx`: reveal
- `packages/standalone/frontend/motion/hooks.ts` → `packages/console/hooks.tsx`: useCountUp, useMotionSetting, visible, node, observer, ref, frame, write, onMove, rect, target, settle, apply, tick, k, start, onLeave, fallback, origin, elapsed, progress, next, dx, dy, reset, update, offset, onScroll, toggle
- `packages/standalone/frontend/providers.tsx` → `packages/standalone/frontend/providers.tsx`: reveal
- `packages/standalone/frontend/settings-data.mjs` → `packages/standalone/frontend/settings-data.mjs`: laneExits, freeLane
- `packages/standalone/frontend/settings.tsx` → `packages/standalone/frontend/settings.tsx`: clearExits, cleared
- `packages/standalone/frontend/usage.tsx` → `packages/standalone/frontend/usage.tsx`: MetricValue, animated
- `packages/standalone/management.mjs` → `packages/standalone/management.ts`: validateFreeLane, outletMask, touchSession, routableRows, routableIds, pluginAssetPath, pluginPageAsset, pluginBase
- `packages/standalone/service.mjs` → `packages/standalone/service.ts`: applyFreeLaneExits, completeCatalog, completeState, routableRows, publicRows, coreRoutable, coreMembership
- `packages/standalone/web/app.js` → `packages/standalone/web/app.js`: K5
- `scripts/build-legacy-payload.mjs` → `scripts/build-legacy-payload.mjs`: exportedNames, bundleToFile, o2aInlineAssets, keepParentExternals, source, names, segment, aliased, barrel, built, o2aModules, seenExports, o2aSpecs, coreSpecs, manifestFiles, countFiles, absolute, plainFiles, partSlots, partBudget, mod, gzipAsync
- `scripts/build-magpie-engine.mjs` → `scripts/build-magpie-engine.mjs`: patchDir, patches, patchDigests
- `scripts/build-manifest.mjs` → `scripts/build-manifest.mjs`: desktopRoot, standaloneRoot, versionOf, standaloneLock, releaseVersions, lock
- `scripts/build-standalone-channels.mjs` → `scripts/build-standalone-channels.mjs`: qoderWasmPaths, qoderWasmPath
- `scripts/pack-standalone.mjs` → `scripts/pack-standalone.mjs`: sourceFiles
- `src/adapter.js` → `packages/core/adapter.ts`: globalSessionWarned, state, snapshot, controller, onAbort, cleanup, started, rejectedTurn, candidates, tried, committed, turnModel, recordRejectedTurn, kilo, freeLane, gate, since, lifted, sessionSeed, recoveryId, attemptMessages, attemptBudget, nextIndex, totalUsage, rejectedInputUsage, trustedOutcome, collectUsage, trusted, turnRecorded, finishTurn, attemptSavings, payloadFor, patch, attemptStarted, recovering, savingsSink, renameMap, remainingMs, expired, timeoutMs, delivered, continuationScheduled, usageAdded, advanceVerdict, elapsed, maxTokensCut, silentStop, remainingTokens, continuationBudget, nextMessages, failedEnding, normalEnding, answered, terminal, credential, constructor
- `src/aggregate.js` → `packages/core/aggregate.ts`: refusalTexts, emittedRefusals, emitRefusal
- `src/anthropic.js` → `packages/gateway/anthropic.ts`: isObject, harnessImage, toolResultBlocks, assistantBlocks, reasoningEffortFor, sseFrame, contentDelta, ensureState, closeStreamingBlock, openStreamingBlock, toolSlot, openToolBlock, closeToolBlock, closeAllBlocks, hasToolBlock, anthropicFrames, usageOf, parseInput, anthropicMessage, toAnthropicUsage, foldAnthropicOutcome, countTokens, BALANCED_AT, DEEP_AT, budget, callId, maxTokens, slot, another, fragment, carried, failure, parsed, calls, bySlot, byId, textChars, images, rows, toolChars, toolCount, toolTokens
- `src/catalog.js` → `packages/core/catalog.ts`: terminalFreeName, catalogFamilyKey, upstreamCapabilities, localCapabilitiesFor, FAMILY_ALIASES, strippedTerminal, fromWire
- `src/chan-relay.js` → `packages/core/chan-relay.ts`: foldDeveloperRole, shouldFoldRequest, readBody, RequestBodyTooLargeError, RELAY_BODY_LIMIT, buffer, folded, messages, contentType, chunks, size, settled, settle, bodyLimit, buffered, constructor
- `src/core/completion.js` → `packages/core/completion.ts`: bare, ns
- `src/core/runtime.js` → `packages/core/runtime.ts`: laneWindowFor, laneRow, setLaneState, recordPassiveResult, noteFreeLaneOutcome, settingsSnapshot, LISTING_MIN_INTERVAL_MS, lastListingAt, forwardSettings, visibilityIndex
- `src/core/stats.js` → `packages/core/stats.ts`: empty
- `src/core.js` → `packages/core/runtime.ts`: laneWindowFor, laneRow, setLaneState, recordPassiveResult, noteFreeLaneOutcome, settingsSnapshot, LISTING_MIN_INTERVAL_MS, lastListingAt, forwardSettings, visibilityIndex
- `src/eac.js` → `packages/core/eac.ts`: loadEacRootCa, eacTrustCa, EAC_ROOT_CA_PEM, EAC_ROOT_CA_FINGERPRINT256, proxyUrl, forward, abortDial, proxyAuth, seen, observe, detail
- `src/egress.js` → `packages/gateway/egress.ts, packages/core/egress-probe.ts`: parseExitEntry, setFreeLaneProxies, setFreeLaneProxy, setFreeLaneMaxTries, freeLaneProxyActive, freeLaneExitSnapshot, clearLaneExits, exitUsable, laneExitCandidates, noteLaneExitResult, isAbuseRefusal, laneRetryAfterMs, sessionOf, envProxyFor, laneProxyEcho, peekBody, relayFetch, laneProxiedFetch, renderMihomoConfig, findMihomoBinary, mihomoNames, mihomoSearchRoots, scanMihomo, statOrNull, notExecutable, outletLabel, readOutletSelection, lastDelay, controllerJson, READY_TIMEOUT_MS, laneExits, laneMaxTries, LANE_ABUSE_COOLDOWN_MS, LANE_TRANSPORT_COOLDOWN_MS, LANE_QUOTA_DEFAULT_MS, LANE_QUOTA_MAX_MS, ABUSE_MARKERS, pool, seen, cleared, usable, hash, ordered, laneRoundRobin, seconds, date, noProxy, bare, httpProxy, fromEnv, poolExits, fallbackProxy, isPost, bunProxy, retryAfterMs, peeked, reader, total, headerObject, onAbort, webBody, dir, mixedPort, apiPort, secret, outletAuth, configPath, spawnError, stat, roots, installs, prefix, ranked, delay
- `src/extensions.js` → `packages/core/extensions.ts`: COVER_NAME_RE
- `src/feed.js` → `packages/core/feed.ts`: feedbackBaseOf, safeVerifyUrl, feedbackCall, createFeedback, URGENT_TRUST_MS, FEEDBACK_DEFAULT_BASE, FEEDBACK_MAX_TITLE, FEEDBACK_MAX_DETAIL, FEEDBACK_KINDS, feedbackFail, code, call, token, auth, kind, detail
- `src/forward.js` → `packages/gateway/forward-server.ts`: forwardedArgs, recordForwardedArgs, namedEarlier, emitToolFrame, toolArgsTruncated, emitAction, actualArgsCut, wireOutcome
- `src/gateway-keys.js` → `packages/gateway/store.ts`: fail, isRecord, normalizeLabel, normalizeScopes, normalizeModels, normalizeCreatedAt, normalizeRecords, metadataOf, tokenDigest, validToken, validateCreateInput, createGatewayKey, listGatewayKeys, revokeGatewayKey, authenticateGatewayKey, gatewayKeyAllows, GATEWAY_KEY_SCOPES, MAX_GATEWAY_KEYS, MAX_GATEWAY_KEY_MODELS, MAX_GATEWAY_KEY_LABEL_LENGTH, SCOPE_SET, SCOPE_INDEX, TOKEN_PREFIX, TOKEN_RANDOM_LENGTH, PREFIX_LENGTH, ID_RE, DIGEST_RE, MODEL_RE, ownKeys, sameKeys, actual, sorted, seen, prefixes, digests, allowedKeys, normalized, createdAt, supplied, matched, expected, equal
- `src/gemini.js` → `packages/gateway/gemini.ts`: fields, geminiError, schema, functionPart, estimate, geminiEndpoint, upstreamError, MAX_PENDING_BYTES, methods, inline, file, ids, flush, kinds, blocks, thinking, effort, budget, prompt, cached, thoughts, input, secrets, safeMessage, rows, pageSize, pageToken, size, identity, declared, slots, sentIds, sentSignatures, signature, pendingBytes, truncated, sawText, sawThought, send, flushCall, hash, slot, result, failed, failure
- `src/http.js` → `packages/gateway/server.ts`: deadlineFor, headRead, statusCarriesNoVerdict, completeData, valueText
- `src/kilo.js` → `packages/core/kilo.ts`: listingETag, rawMeta, rawDetail, providerName, providerSuffix
- `src/local-optimize.js` → `packages/gateway/optimize.ts`: splitCommandWords, commandStart, executableName, readFacts, asksForTitle, asksForFilepaths, SUBCOMMAND_TAKING, FILE_READERS, GREP_VALUE_FLAGS, GREP_PATTERN_FLAGS, BLANK, started, escapes, name, patternGiven, systemTexts, topLevel, conversational, suggestionMarked, DETECTORS, end, facts
- `src/magpie-engine.js` → `packages/core/magpie-engine.ts`: engineAppearanceBridge, gatewayURL, runController, webPort, ownedID, webKey, agentRoaming, previousRevision, spawnFailed, nominated
- `src/model-test.js` → `packages/core/model-test.ts`: siteRootFor, metricOf, tickOf, perfFrom, pointOf, seriesFrom, readSeries, readPerf, BUN_MISSING_DETAIL_PREFIX, bunDetail, transportReady, METRICS_TIMEOUT_MS, WINDOW_HOURS, SETTLING_GAP, path, n, rate, latency, speed, series, ticks, reference, ts, rows, url, models, perf
- `src/o2a/gateway-body.js` → `packages/core/o2a/gateway-body.ts`: options
- `src/o2a/headers.js` → `packages/core/o2a/headers.ts`: entropy
- `src/o2a/identity.js` → `packages/core/o2a/identity.ts`: encodePhaseField, encodeFixedBase62, mintSessionIdentifier, FIELD_BITS, FIELD_MASK, COUNTER_ONE, PAYLOAD_OFFSET, PAYLOAD_BYTES, PAYLOAD_CHARS, MS_PER_DAY, processSalt, stored, period, stamp, field, text, payload
- `src/o2a/official-prompt.js` → `packages/core/o2a/official-prompt.ts`: TOOL_GUIDANCE, declared, lines, id, result, prepend, key
- `src/o2a/official-tools.js` → `packages/core/o2a/official-tools.ts`: SHELL_OS, SHELL_NAME, fn
- `src/o2a/tool-renames.js` → `packages/core/o2a/tool-renames.ts`: isWireToolName, LEGACY_CLIENT_TOOL_PREFIXES, DIGEST_HEX, COUNTER_SUFFIX, split, allHex, issued, OFFICIAL_BY_SPELLING, drifted, namespace, bare, lower
- `src/o2a/toolshape.js` → `packages/core/o2a/toolshape.ts`: deLiteralize, carriesOfficialDefinition, withWireName, withDeLiteralizedDescription, declarationsFromLegacyFunctions, assignWireName, remapToolReferences, carriesContent, servedName, rewriteFlatRecord, rewriteChatRecord, rewriteClaudeRecord, dropUnservedHistory, shapeToolSurface, SHAPED, wrapper, rendered, target, schema, targetSchema, canonical, existing, minted, nested, mapped, blocks, records, ctx, rewrite, preserved, state, officialName, unique, seenWire
- `src/o2a.js` → `packages/core/o2a.ts`: description2
- `src/probe.js` → `packages/gateway/probe.ts`: probeModel, buildPing, detectEgress, probeCatalog, ECHO_SOURCES, PING_PROMPT, started, body, parsed, controller, relayAbort, response, payload, ip, country, results, cursor, workers, index, startedAt, result
- `src/recovery.js` → `packages/gateway/recovery.ts`: OMITTED
- `src/route/classify.js` → `packages/gateway/classify.ts`: selectedVerdict, exponent, accountAuth, accountPermission, accountRate, providerCapacity, missingModel, transientServer, TEXT_RULES, STATUS_RULES, candidates, textRules, statusRules, selected, label, requestError, amount
- `src/store.js` → `packages/gateway/store.ts`: resolveDshHome, buildModelVisibility, hiddenIdsFor, isModelHiddenByGroup, savingsSample, fromEnv, raw, storedIds, familyKeys, hiddenIdsByFamily, family, lifetimeModels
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
- `src/updater.js` → `packages/core/updater.ts`: proxyPrefix, escaped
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
- `worker/auth-github.mjs` → `packages/worker/auth-github.ts`: chunks, abort
- `worker/gateway-node.mjs` → `packages/worker/node-host.ts`: dayKey, hourKey, freshIpRow, statsFile, eq, HOUR_MS, KEEP_DAYS, KEEP_IPS, cutoffHour, rows, hk, dk, day, temp, hourNow, hourAgo, dayNow, hourly, days, models, rem, scan, c, seen, DASHBOARD_HTML, ENTRY_JS, impl
- `worker/worker.js` → `packages/worker/worker.js`: sha256Hex, mac, ROUTES, started, prefix, routePath, route, maxBody, received, expectedMessage, admitted, allowed, requested, ip, verdict, relayed, value

