"use client";

import {Overlay} from "../ui/primitives/surfaces";
import {UiButton} from "../ui/UiButton";
import {UiNotice} from "../ui/UiFeedback";
import {UiStack} from "../ui/UiSheet";
import {UiQuote} from "../ui/UiQuote";
import {UiSkeleton} from "../ui/UiEmpty";
import {signalDisplayTextV1} from "./signal-display-text";
import Link from "next/link";
import { ArrowRight, SpinnerGap } from "@phosphor-icons/react";
import { useLocale } from "next-intl";

import { MfpHighlightedText } from "@/components/brands/MfpEvidence";
import { SignalSourceIcon } from "@/components/signal-v2/SignalSourceIcon";
import { WorkspaceDrawer } from "@/components/workspace/WorkspaceShell";
import { formatSignalEvidenceDateV1 } from "./signal-evidence-date";

export type SignalEvidenceDrawerRecord = {
  body: string;
  id: string;
  occurredAt: string | null;
  originalUrl?: string | null;
  platform?: string | null;
  provenanceLabel?: string | null;
  quote?: string | null;
};

export function SignalEvidenceDrawer({
  asSheet,
  ariaLabel,
  closeLabel,
  emptyLabel,
  errorMessage,
  eyebrow,
  getEnrichedHref,
  loadMoreLabel,
  loading,
  loadingLabel,
  onClose,
  onLoadMore,
  onOpenEnriched,
  openOriginalLabel,
  openingEnrichedLabel,
  openingRecordId,
  records,
  title,
  intro,
  timeZone,
  viewEnrichedLabel
}: {
  asSheet?:boolean;
  ariaLabel: string;
  closeLabel: string;
  emptyLabel?: string;
  errorMessage?: string | null;
  eyebrow: string;
  getEnrichedHref?: (record: SignalEvidenceDrawerRecord) => string;
  intro: string;
  loadMoreLabel?: string;
  loading: boolean;
  loadingLabel: string;
  onClose: () => void;
  onLoadMore?: () => void;
  onOpenEnriched?: (record: SignalEvidenceDrawerRecord) => void;
  openOriginalLabel: string;
  openingEnrichedLabel: string;
  openingRecordId?: string | null;
  records: SignalEvidenceDrawerRecord[];
  title: string;
  timeZone?: string;
  viewEnrichedLabel: string;
}) {
  const locale = useLocale();

  if (asSheet) return <Overlay kind="sheet" title={ariaLabel} open onOpenChange={open=>{if(!open)onClose()}}>
    <UiStack>
      <p>{intro}</p>
      {errorMessage ? <UiNotice tone="error">{errorMessage}</UiNotice>
        : !records.length ? loading ? <UiSkeleton label={loadingLabel}/> : <UiNotice>{emptyLabel}</UiNotice>
        : records.map(record=><UiQuote key={record.id} platform={record.platform} source={openOriginalLabel}
          date={formatSignalEvidenceDateV1(record.occurredAt,locale,timeZone)} href={record.originalUrl}
          actions={onOpenEnriched && <UiButton busy={openingRecordId===record.id}
            onClick={()=>onOpenEnriched(record)}>{viewEnrichedLabel}</UiButton>}>
          {signalDisplayTextV1(record.body)}
        </UiQuote>)}
      {onLoadMore && <UiButton busy={loading} onClick={onLoadMore}>{loadMoreLabel}</UiButton>}
    </UiStack>
  </Overlay>;

  return (
    <WorkspaceDrawer
      ariaLabel={ariaLabel}
      bodyClassName="signal-v2-tn__evidence-body"
      closeLabel={closeLabel}
      eyebrow={eyebrow}
      layerClassName="signal-v2-tn__evidence-layer"
      onClose={onClose}
      panelClassName="signal-v2-tn__evidence"
      scrimClassName="signal-v2-tn__scrim"
      title={title}
    >
        <p className="signal-v2-tn__evidence-intro">{intro}</p>
        <div className="signal-v2-tn__evidence-list">
          {loading && records.length === 0 ? (
            Array.from({ length: 5 }, (_, index) => <i key={index} />)
          ) : errorMessage ? (
            <p className="signal-v2-tn__inline-error" role="alert">{errorMessage}</p>
          ) : records.length === 0 ? (
            <p className="signal-v2-tn__inline-error">{emptyLabel}</p>
          ) : records.map((record) => {
            const quote = uniqueQuote(record.body, record.quote);
            const href = getEnrichedHref?.(record);
            const opening = openingRecordId === record.id;
            return (
              <article key={record.id}>
                <div>
                  <strong>
                    <SignalSourceIcon
                      label={record.platform ?? undefined}
                      platform={record.platform ?? null}
                      size={16}
                    />
                    {record.platform ?? "—"}
                  </strong>
                  <time>{formatSignalEvidenceDateV1(record.occurredAt, locale, timeZone)}</time>
                </div>
                <p><MfpHighlightedText text={record.body} quotes={record.quote ? [record.quote] : []}/></p>
                {record.provenanceLabel ? <small>{record.provenanceLabel}</small> : null}
                {quote ? <blockquote>{quote}</blockquote> : null}
                <div className="signal-v2-tn__evidence-actions">
                  {onOpenEnriched ? (
                    <button
                      aria-busy={opening}
                      disabled={Boolean(openingRecordId)}
                      onClick={() => onOpenEnriched(record)}
                      type="button"
                    >
                      {opening ? <>{openingEnrichedLabel}<SpinnerGap className="signal-v2-tn__navigation-spinner" size={13} /></> : <>{viewEnrichedLabel}<ArrowRight size={13} /></>}
                    </button>
                  ) : href ? (
                    <Link href={href} prefetch={false}>{viewEnrichedLabel}<ArrowRight size={13} /></Link>
                  ) : null}
                  {record.originalUrl ? (
                    <a href={record.originalUrl} rel="noreferrer" target="_blank">
                      {openOriginalLabel}<ArrowRight size={13} />
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
        {onLoadMore && loadMoreLabel ? (
          <button
            className="signal-v2-tn__button signal-v2-tn__load-more"
            disabled={loading}
            onClick={onLoadMore}
            type="button"
          >
            {loading ? loadingLabel : loadMoreLabel}
          </button>
        ) : null}
    </WorkspaceDrawer>
  );
}

function uniqueQuote(body: string, quote: string | null | undefined) {
  const trimmed = quote?.trim();
  if (!trimmed) return null;
  const normalize = (value: string) => value
    .toLocaleLowerCase()
    .replace(/\s+/gu, " ")
    .replace(/[\p{P}\p{S}]+/gu, "")
    .trim();
  const normalizedBody = normalize(body);
  const normalizedQuote = normalize(trimmed);
  if (
    normalizedBody === normalizedQuote
    || normalizedBody.includes(normalizedQuote)
    || normalizedQuote.includes(normalizedBody)
  ) return null;
  return trimmed;
}
