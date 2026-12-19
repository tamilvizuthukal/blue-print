import React from 'react';
import { Blueprint } from '../types';
import { formatMark } from '../services/reportUtils';
import { ReportData } from '../hooks/useReportData';
import { ReportHeader } from './reports/ReportHeader';

interface Report3Props {
    blueprint: Blueprint;
    data: ReportData;
}

/**
 * Report3: Unit Wise Analysis
 * 
 * Features:
 * - Table content only (all top headers removed)
 * - Enforced A4 Landscape mode for screen and print
 * - Aggregated Internal Choice rows at unit end
 * - Internal choices highlighted in light gray
 * - Choice items excluded from totals/time counts
 */
export const Report3: React.FC<Report3Props> = ({ blueprint, data }) => {
    const { matrixRows } = data;

    const settings = React.useMemo(() => {
        const defaultSettings = {
            fontFamily: 'TAU-Paalai',
            fontFamilyEnglish: 'Times New Roman',
            fontSizeTamil: 7,
            fontSizeEnglish: 10,
            fontSizeBody: 10,
        };

        let localSettings: any = {};
        try {
            const stored = localStorage.getItem(`bp_settings_${blueprint.id}_report3`);
            if (stored) localSettings = JSON.parse(stored);
        } catch (e) { }

        const perReport = (blueprint.perReportSettings?.report3 || {}) as any;
        const globalSettings = blueprint.reportSettings || {};

        return {
            ...defaultSettings,
            ...globalSettings,
            ...perReport,
            ...localSettings
        };
    }, [blueprint]);

    // Column-by-column aggregates (Total Item row)
    const columnTotals = React.useMemo(() => {
        const counts = {
            cp: { CP1: 0, CP2: 0, CP3: 0, CP4: 0, CP5: 0, CP6: 0, CP7: 0 },
            levels: { B: 0, A: 0, P: 0 },
            formats: { SR1: 0, SR2: 0, CRS1: 0, CRS2: 0, CRL: 0 }
        };
        const scores = {
            cp: { CP1: 0, CP2: 0, CP3: 0, CP4: 0, CP5: 0, CP6: 0, CP7: 0 },
            levels: { B: 0, A: 0, P: 0 },
            formats: { SR1: 0, SR2: 0, CRS1: 0, CRS2: 0, CRL: 0 }
        };
        let grandTime = 0;
        let grandItems = 0;
        let grandScore = 0;

        matrixRows.forEach(unit => {
            unit.subUnits.forEach((sub: any) => {
                // Internal choice rows don't count towards grand totals as per request
                if (sub.isInternalChoiceRow) return;

                const stats = sub.statsA;
                
                // CPs
                ['CP1', 'CP2', 'CP3', 'CP4', 'CP5', 'CP6', 'CP7'].forEach(cp => {
                    counts.cp[cp as keyof typeof counts.cp] += stats.cp[cp].count;
                    scores.cp[cp as keyof typeof scores.cp] += stats.cp[cp].score;
                });

                // Levels
                ['B', 'A', 'P'].forEach(kl => {
                    counts.levels[kl as keyof typeof counts.levels] += stats.levels[kl].count;
                    scores.levels[kl as keyof typeof scores.levels] += stats.levels[kl].score;
                });

                // Formats
                ['SR1', 'SR2', 'CRS1', 'CRS2', 'CRL'].forEach(fmt => {
                    counts.formats[fmt as keyof typeof counts.formats] += stats.formats[fmt].count;
                    scores.formats[fmt as keyof typeof scores.formats] += stats.formats[fmt].score;
                });

                grandTime += sub.timeA;
                grandItems += sub.itemsA;
                grandScore += sub.scoreA;
            });
        });

        return { counts, scores, grandTime, grandItems, grandScore };
    }, [matrixRows]);

    const narrowThStyle: React.CSSProperties = {
        padding: '2px 1px',
        textAlign: 'center',
        verticalAlign: 'middle',
        fontSize: '6.5pt',
        whiteSpace: 'normal',
        wordBreak: 'break-word',
        overflowWrap: 'break-word',
        lineHeight: 1.05,
        fontFamily: `${settings.fontFamilyEnglish || 'Times New Roman'}, serif`,
    };

    const narrowTdStyle: React.CSSProperties = {
        padding: '2px 1px',
        textAlign: 'center',
        verticalAlign: 'middle',
        fontSize: '7.5pt',
        lineHeight: 1.1,
        fontFamily: `${settings.fontFamilyEnglish || 'Times New Roman'}, serif`,
    };

    const contentCellStyle: React.CSSProperties = {
        whiteSpace: 'normal',
        wordBreak: 'break-word',
        overflowWrap: 'break-word',
        verticalAlign: 'top',
        padding: '2px 4px',
        lineHeight: 1.2,
        fontSize: '11px',
        fontFamily: "'TAU-Paalai', 'Times New Roman', serif",
        fontStyle: 'normal',
        fontWeight: 'normal',
    };

    return (
        <div className="report3-container w-full">
            <div className="report-page bg-white p-[10mm] print:p-0 text-black shadow-lg mx-auto relative portrait"
                 style={{ width: '210mm', minHeight: '297mm', boxSizing: 'border-box' }}>
                <div style={{ breakAfter: 'avoid', pageBreakAfter: 'avoid' }}>
                    <ReportHeader blueprint={blueprint} sectionTitle="PART – II : UNIT WISE ANALYSIS" orientation="portrait" />
                </div>
                <table className="w-full border-collapse border-2 border-black mt-2"
                       style={{ tableLayout: 'fixed', width: '100%', fontSize: '8pt', pageBreakBefore: 'avoid', breakBefore: 'avoid' }}>
                    <colgroup>
                        <col style={{ width: '7%' }} />
                        <col style={{ width: '21%' }} />
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '2.9%' }} />
                        <col style={{ width: '3.375%' }} />
                        <col style={{ width: '3.375%' }} />
                        <col style={{ width: '3.375%' }} />
                        <col style={{ width: '3.375%' }} />
                        <col style={{ width: '3.375%' }} />
                        <col style={{ width: '3.375%' }} />
                        <col style={{ width: '3.375%' }} />
                        <col style={{ width: '3.375%' }} />
                    </colgroup>
                    <thead>
                        <tr className="bg-transparent">
                            <th colSpan={3} className="border border-black p-1 text-[10pt] font-bold">Content Area</th>
                            <th colSpan={7} className="border border-black p-1 text-[10pt] font-bold">Cognitive Process</th>
                            <th colSpan={3} className="border border-black p-1 text-[10pt] font-bold">Knowledge Level</th>
                            <th colSpan={5} className="border border-black p-1 text-[10pt] font-bold">Item Format</th>
                            <th rowSpan={2} className="border border-black" style={{ ...narrowThStyle, writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>Answering Time</th>
                            <th rowSpan={2} className="border border-black" style={{ ...narrowThStyle, writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>Item</th>
                            <th rowSpan={2} className="border border-black" style={{ ...narrowThStyle, writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>Total Score</th>
                        </tr>
                        <tr className="bg-transparent">
                            <th className="border border-black p-1 text-[10pt] font-bold" style={{ whiteSpace: 'normal', overflowWrap: 'break-word' }}>Topic / Unit / Chapter</th>
                            <th className="border border-black p-1 text-[10pt] font-normal" style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>Learning Objective</th>
                            <th className="border border-black p-1 text-[10pt] font-normal">Sub Topic / Sub Unit / Discourse</th>
                            
                            {[
                                { key: 'CP1', label: 'CP₁' },
                                { key: 'CP2', label: 'CP₂' },
                                { key: 'CP3', label: 'CP₃' },
                                { key: 'CP4', label: 'CP₄' },
                                { key: 'CP5', label: 'CP₅' },
                                { key: 'CP6', label: 'CP₆' },
                                { key: 'CP7', label: 'CP₇' }
                            ].map(cp => (
                                <th key={cp.key} className="border border-black" style={narrowThStyle}>{cp.label}</th>
                            ))}
                            {['B', 'A', 'P'].map(kl => (
                                <th key={kl} className="border border-black" style={narrowThStyle}>{kl}</th>
                            ))}
                            {[
                                { key: 'SR1', label: 'SR₁' },
                                { key: 'SR2', label: 'SR₂' },
                                { key: 'CRS1', label: 'CRS₁' },
                                { key: 'CRS2', label: 'CRS₂' },
                                { key: 'CRL', label: 'CRL' }
                            ].map(fmt => (
                                <th key={fmt.key} className="border border-black" style={narrowThStyle}>{fmt.label}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {matrixRows.map((unit, unitIdx) => {
                            const rowCount = unit.subUnits.length;
                            return unit.subUnits.map((sub: any, subIdx: number) => {
                                const isInternal = sub.isInternalChoiceRow;
                                return (
                                    <tr key={`unit-${unitIdx}-sub-${subIdx}`}
                                        className="report3-data-row"
                                        style={{
                                            height: '22px',
                                            backgroundColor: isInternal ? '#e5e7eb' : 'transparent'
                                        }}>
                                        
                                        {subIdx === 0 && (
                                            <>
                                                <td rowSpan={rowCount} className="border border-black text-center tamil-font" style={{ ...contentCellStyle, verticalAlign: 'middle', textAlign: 'center', padding: '2px 1px' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
                                                        <span style={{
                                                            display: 'inline-block',
                                                            writingMode: 'vertical-rl',
                                                            transform: 'rotate(180deg)',
                                                            textAlign: 'center',
                                                            lineHeight: 1.15,
                                                            whiteSpace: 'normal',
                                                            wordBreak: 'keep-all',
                                                            overflowWrap: 'normal',
                                                            maxHeight: `${Math.max(72, rowCount * 28)}px`
                                                        }}>
                                                            {unit.unitNumber}. {unit.unitName}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td rowSpan={rowCount} className="border border-black" style={contentCellStyle}>
                                                    {unit.learningObjective}
                                                </td>
                                            </>
                                        )}

                                        <td className="border border-black text-left tamil-font" style={{ padding: '2px 4px', verticalAlign: 'middle', lineHeight: 1.2, wordBreak: 'break-word' }}>
                                            {sub.subTopicName}
                                        </td>

                                        {/* CP Stats */}
                                        {['CP1', 'CP2', 'CP3', 'CP4', 'CP5', 'CP6', 'CP7'].map(cp => (
                                            <td key={cp} className="border border-black" style={narrowTdStyle}>
                                                {sub.statsA.cp[cp].score > 0 ? (
                                                    <>{sub.statsA.cp[cp].count}({formatMark(sub.statsA.cp[cp].score)})</>
                                                ) : ''}
                                            </td>
                                        ))}

                                        {/* KL Stats */}
                                        {['B', 'A', 'P'].map(kl => (
                                            <td key={kl} className="border border-black font-bold" style={narrowTdStyle}>
                                                {sub.statsA.levels[kl].score > 0 ? (
                                                    <>{sub.statsA.levels[kl].count}({formatMark(sub.statsA.levels[kl].score)})</>
                                                ) : ''}
                                            </td>
                                        ))}

                                        {/* Format Stats */}
                                        {['SR1', 'SR2', 'CRS1', 'CRS2', 'CRL'].map(fmt => (
                                            <td key={fmt} className="border border-black" style={narrowTdStyle}>
                                                {sub.statsA.formats[fmt].score > 0 ? (
                                                    <>{sub.statsA.formats[fmt].count}({formatMark(sub.statsA.formats[fmt].score)})</>
                                                ) : ''}
                                            </td>
                                        ))}

                                        {/* Answering Time */}
                                        <td className="border border-black font-bold" style={narrowTdStyle}>
                                            {isInternal ? (
                                                sub.hasInternalChoice ? (sub.timeA ? sub.timeA : '') : '-'
                                            ) : (
                                                sub.timeA ? sub.timeA : ''
                                            )}
                                        </td>

                                         {subIdx % 2 === 0 && (
                                             <>
                                                 <td rowSpan={2} className="border border-black font-bold bg-transparent" style={narrowTdStyle}>
                                                     {sub.itemsA || ''}
                                                 </td>
                                                 <td rowSpan={2} className="border border-black font-black bg-transparent" style={narrowTdStyle}>
                                                     {sub.scoreA ? formatMark(sub.scoreA) : ''}
                                                 </td>
                                             </>
                                         )}
                                    </tr>
                                );
                            });
                        })}

                        {/* Total Item Row */}
                        <tr className="bg-transparent font-bold">
                            <td colSpan={3} className="border border-black p-1 text-center font-bold" style={{ fontSize: `${settings.fontSizeEnglish || settings.fontSizeBody || 10}pt` }}>Total Item</td>
                            
                            {/* CP Item Totals */}
                            {['CP1', 'CP2', 'CP3', 'CP4', 'CP5', 'CP6', 'CP7'].map(cp => (
                                <td key={cp} className="border border-black text-center" style={narrowTdStyle}>
                                    {columnTotals.counts.cp[cp as keyof typeof columnTotals.counts.cp] || ''}
                                </td>
                            ))}

                            {/* Level Item Totals */}
                            {['B', 'A', 'P'].map(kl => (
                                <td key={kl} className="border border-black text-center" style={narrowTdStyle}>
                                    {columnTotals.counts.levels[kl as keyof typeof columnTotals.counts.levels] || ''}
                                </td>
                            ))}

                            {/* Format Item Totals */}
                            {['SR1', 'SR2', 'CRS1', 'CRS2', 'CRL'].map(fmt => (
                                <td key={fmt} className="border border-black text-center" style={narrowTdStyle}>
                                    {columnTotals.counts.formats[fmt as keyof typeof columnTotals.counts.formats] || ''}
                                </td>
                            ))}

                            {/* Answering Time Grand Total (spanned) */}
                            <td rowSpan={2} className="border border-black text-center font-bold" style={narrowTdStyle}>
                                {columnTotals.grandTime || ''}
                            </td>

                            {/* Total Item Grand Total */}
                            <td className="border border-black text-center font-bold" style={narrowTdStyle}>
                                {columnTotals.grandItems || ''}
                            </td>

                            {/* Total Score cell is empty in Total Item row */}
                            <td className="border border-black bg-transparent"></td>
                        </tr>

                        {/* Total Score Row */}
                        <tr className="bg-transparent font-bold">
                            <td colSpan={3} className="border border-black p-1 text-center font-bold" style={{ fontSize: `${settings.fontSizeEnglish || settings.fontSizeBody || 10}pt` }}>Total Score</td>
                            
                            {/* CP Score Totals */}
                            {['CP1', 'CP2', 'CP3', 'CP4', 'CP5', 'CP6', 'CP7'].map(cp => (
                                <td key={cp} className="border border-black text-center" style={narrowTdStyle}>
                                    {columnTotals.scores.cp[cp as keyof typeof columnTotals.scores.cp] || ''}
                                </td>
                            ))}

                            {/* Level Score Totals */}
                            {['B', 'A', 'P'].map(kl => (
                                <td key={kl} className="border border-black text-center" style={narrowTdStyle}>
                                    {columnTotals.scores.levels[kl as keyof typeof columnTotals.scores.levels] || ''}
                                </td>
                            ))}

                            {/* Format Score Totals */}
                            {['SR1', 'SR2', 'CRS1', 'CRS2', 'CRL'].map(fmt => (
                                <td key={fmt} className="border border-black text-center" style={narrowTdStyle}>
                                    {columnTotals.scores.formats[fmt as keyof typeof columnTotals.scores.formats] || ''}
                                </td>
                            ))}

                            {/* Total Item cell is blacked out / empty in Total Score row */}
                            <td className="border border-black" style={{ backgroundColor: '#000000' }}></td>

                            {/* Total Score Grand Total */}
                            <td className="border border-black text-center font-bold" style={narrowTdStyle}>
                                {formatMark(columnTotals.grandScore)}
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <style dangerouslySetInnerHTML={{ __html: `
                .font-report {
                    font-family: '${settings.fontFamilyEnglish || 'Times New Roman'}', serif !important;
                }
                .tamil-font {
                    font-family: 'TAU-Paalai', 'Times New Roman', serif !important;
                    font-style: normal !important;
                    font-weight: normal !important;
                    font-size: 11px !important;
                    line-height: 1.3 !important;
                }
                .english-font {
                    font-family: '${settings.fontFamilyEnglish || 'Times New Roman'}', serif !important;
                    font-size: 7.5pt !important;
                }
                
                /* Dynamic font size for English elements in Report 3 */
                .report3-container,
                .report3-container table,
                .report3-container th,
                .report3-container td,
                .report3-container div,
                .report3-container span,
                .report3-container p,
                .report3-container h3 {
                    font-size: ${settings.fontSizeEnglish || settings.fontSizeBody || 10}pt;
                }
                
                /* Override tailwind text-[10pt] and text-[7pt] classes */
                .report3-container .text-\\[10pt\\] {
                    font-size: ${settings.fontSizeEnglish || settings.fontSizeBody || 10}pt !important;
                }
                .report3-container .text-\\[7pt\\] {
                    font-size: ${settings.fontSizeTamil || 7}pt !important;
                }
                
                /* Ensure specific elements like headers scale too */
                .report3-container th {
                    font-size: 6.5pt !important;
                    line-height: 1.05 !important;
                    padding: 2px 1px !important;
                    white-space: normal !important;
                    overflow-wrap: break-word !important;
                    word-break: break-word !important;
                }
                .report3-container td {
                    font-size: 7.5pt;
                }
                .report3-container tbody tr.report3-data-row {
                    height: 22px;
                }
                .report3-container td.tamil-font {
                    font-family: 'TAU-Paalai', 'Times New Roman', serif !important;
                    font-style: normal !important;
                    font-weight: normal !important;
                    font-size: 11px !important;
                    line-height: 1.2 !important;
                }

                @media print {
                    @page {
                        size: A4 portrait;
                    }
                    .report-page {
                        box-shadow: none !important;
                        margin: 0 !important;
                        width: 100% !important;
                        min-height: 0 !important;
                        height: auto !important;
                        page-break-after: auto !important;
                        page-break-inside: auto !important;
                        break-after: auto !important;
                    }
                    thead {
                        display: table-header-group !important;
                    }
                    tr {
                        page-break-inside: avoid !important;
                    }
                    table {
                        page-break-inside: auto !important;
                    }
                    .tamil-font {
                        font-family: 'TAU-Paalai', 'Times New Roman', serif !important;
                        font-style: normal !important;
                        font-weight: normal !important;
                        font-size: 11px !important;
                        line-height: 1.3 !important;
                    }
                }
            ` }} />
        </div>
    );
};
