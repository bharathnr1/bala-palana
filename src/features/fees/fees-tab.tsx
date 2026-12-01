import { EmptyState } from "@/components/empty-state";
import { DocumentLink } from "@/features/documents/document-link";
import { formatDateOrDash } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { strings } from "@/lib/strings";
import type { FeeTotals, FeeWithBalance, PaymentModeOption } from "@/server/fees/queries";

import { DeleteFeeButton, VoidPaymentButton } from "./fee-actions";
import { FeeForm } from "./fee-form";
import { PaymentForm } from "./payment-form";

function groupByYear(fees: FeeWithBalance[]): { year: string; fees: FeeWithBalance[] }[] {
  const groups: { year: string; fees: FeeWithBalance[] }[] = [];
  for (const fee of fees) {
    const last = groups.at(-1);
    if (last?.year === fee.academicYear) last.fees.push(fee);
    else groups.push({ year: fee.academicYear, fees: [fee] });
  }
  return groups;
}

function YearTotals({ fees }: { fees: FeeWithBalance[] }) {
  const balance = fees.reduce((sum, fee) => sum + fee.balancePaise, 0);
  const paid = fees.reduce((sum, fee) => sum + fee.paidPaise, 0);
  return (
    <p className="text-muted-foreground text-xs">
      {strings.fees.tab.paid(formatINR(paid))}
      {balance > 0
        ? ` · ${strings.fees.tab.balance(formatINR(balance))}`
        : ` · ${strings.fees.tab.settled}`}
    </p>
  );
}

/**
 * The Fees tab (M7-02, D11): dues, payments and the balance for each academic
 * year. Admin records and voids; management and coordinator read (fee.write is
 * admin-only, 03 § Permission matrix).
 */
export function FeesTab({
  childId,
  fees,
  totals,
  modes,
  academicYear,
  canWrite,
}: {
  childId: string;
  fees: FeeWithBalance[];
  totals: FeeTotals;
  modes: PaymentModeOption[];
  academicYear: string;
  canWrite: boolean;
}) {
  return (
    <div className="space-y-8">
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: strings.fees.tab.totalsDue, value: totals.duePaise },
          { label: strings.fees.tab.totalsPaid, value: totals.paidPaise },
          { label: strings.fees.tab.totalsBalance, value: totals.balancePaise },
        ].map((tile) => (
          <div key={tile.label} className="bg-muted rounded-xl p-3">
            <dt className="text-muted-foreground text-xs">{tile.label}</dt>
            <dd className="text-sm font-semibold">{formatINR(tile.value)}</dd>
          </div>
        ))}
      </dl>

      {canWrite ? (
        <section aria-labelledby="fees-add">
          <h2 id="fees-add" className="mb-3 text-sm font-semibold">
            {strings.fees.tab.addTitle}
          </h2>
          <FeeForm childId={childId} academicYear={academicYear} />
        </section>
      ) : (
        <p className="text-muted-foreground text-sm">{strings.fees.tab.readOnly}</p>
      )}

      {fees.length === 0 ? (
        <EmptyState title={strings.fees.tab.empty} />
      ) : (
        groupByYear(fees).map((group) => (
          <section key={group.year} aria-labelledby={`fees-year-${group.year}`}>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id={`fees-year-${group.year}`} className="text-sm font-semibold">
                {group.year}
              </h2>
              <YearTotals fees={group.fees} />
            </div>

            <ul className="space-y-4">
              {group.fees.map((fee) => (
                <li key={fee.id} className="border-border space-y-3 rounded-xl border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">{fee.description}</p>
                      <p className="text-muted-foreground text-xs">
                        {strings.fees.tab.dueOn}: {formatDateOrDash(fee.dueOn)}
                      </p>
                    </div>
                    <p className="text-sm">
                      {strings.fees.tab.paid(formatINR(fee.paidPaise))} ·{" "}
                      {fee.balancePaise > 0
                        ? strings.fees.tab.balance(formatINR(fee.balancePaise))
                        : strings.fees.tab.settled}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                      {strings.fees.tab.paymentsTitle}
                    </h3>
                    {fee.payments.length === 0 ? (
                      <p className="text-muted-foreground text-sm">
                        {strings.fees.tab.noPayments}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {fee.payments.map((row) => (
                          <li
                            key={row.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-sm"
                          >
                            <span>
                              {[
                                formatDateOrDash(row.paidOn),
                                formatINR(row.amountPaise),
                                row.modeLabel,
                                row.reference,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                            <span className="inline-flex flex-wrap items-center gap-2">
                              {row.receiptDocumentId ? (
                                <DocumentLink
                                  id={row.receiptDocumentId}
                                  label={strings.fees.tab.receipt}
                                />
                              ) : null}
                              {canWrite ? <VoidPaymentButton id={row.id} /> : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {canWrite ? (
                    <>
                      <details className="rounded-lg border border-border p-3">
                        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">
                          {strings.fees.tab.openPayment}
                        </summary>
                        <div className="pt-3">
                          <PaymentForm childId={childId} feeId={fee.id} modes={modes} />
                        </div>
                      </details>
                      <DeleteFeeButton id={fee.id} />
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
