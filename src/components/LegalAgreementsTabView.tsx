import React, { useState } from 'react';
import { FileCheck2, Pencil, Scale } from 'lucide-react';
import type {
  LegalAcceptanceRecord,
  LegalAgreementDoc,
  UserAccount,
} from '../types';
import {
  LegalAgreementsPanel,
  OwnerLegalConfirmationsPanel,
  OwnerLegalDocumentsEditor,
} from './LegalAgreementsModal';

interface LegalAgreementsTabViewProps {
  currentUser: UserAccount;
  brandName?: string;
  customDocuments?: LegalAgreementDoc[];
  bundleVersion?: string;
  legalAcceptances: LegalAcceptanceRecord[];
  onLegalAccepted: (res: { user: UserAccount; record: LegalAcceptanceRecord }) => void;
  onLegalMarkedRead: (rec: LegalAcceptanceRecord) => void;
  onDocumentsUpdated?: (res: { documents: LegalAgreementDoc[]; bundleVersion: string }) => void;
}

export const LegalAgreementsTabView: React.FC<LegalAgreementsTabViewProps> = ({
  currentUser,
  brandName = 'ЭТАЛОН ПРАВИЛО',
  customDocuments,
  bundleVersion,
  legalAcceptances,
  onLegalAccepted,
  onLegalMarkedRead,
  onDocumentsUpdated,
}) => {
  const isOwner = currentUser.role === 'owner';
  const [ownerMode, setOwnerMode] = useState<'overview' | 'editor'>('overview');

  const unreadCount = legalAcceptances.filter(
    (r) => r.ownerNotificationStatus !== 'read_by_owner'
  ).length;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b st-border">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl st-accent-soft flex items-center justify-center shrink-0">
            <Scale className="w-5 h-5 st-accent-text" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold">
              Юридические соглашения и подтверждения о прочтении
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs st-muted mt-0.5">
              <span>{brandName}</span>
              <span aria-hidden="true">·</span>
              <span>
                {isOwner
                  ? 'Управление текстами документов и журнал ознакомления сотрудников и клиентов'
                  : 'Обязательные правила, политика конфиденциальности, согласия и статус ознакомления'}
              </span>
            </div>
          </div>
        </div>

        {isOwner && (
          <div className="flex items-center gap-1 p-1 rounded-xl st-surface-muted border st-border">
            <button
              type="button"
              onClick={() => setOwnerMode('overview')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                ownerMode === 'overview'
                  ? 'st-surface shadow-xs font-semibold'
                  : 'st-muted hover:opacity-90'
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5 st-accent-text" />
              <span>
                Подтверждения и перечень
                {unreadCount > 0 ? ` (${unreadCount})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setOwnerMode('editor')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                ownerMode === 'editor'
                  ? 'st-surface shadow-xs font-semibold'
                  : 'st-muted hover:opacity-90'
              }`}
            >
              <Pencil className="w-3.5 h-3.5 st-accent-text" />
              <span>Редактор текстов</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Workspace */}
      {isOwner ? (
        ownerMode === 'editor' ? (
          <OwnerLegalDocumentsEditor
            documents={customDocuments}
            bundleVersion={bundleVersion}
            onUpdated={onDocumentsUpdated}
          />
        ) : (
          <div className="space-y-6">
            <OwnerLegalConfirmationsPanel
              confirmations={legalAcceptances}
              onMarkedRead={onLegalMarkedRead}
            />
            <LegalAgreementsPanel
              currentUser={currentUser}
              brandName={brandName}
              customDocuments={customDocuments}
              bundleVersion={bundleVersion}
              onAccepted={onLegalAccepted}
              onDocumentsUpdated={onDocumentsUpdated}
            />
          </div>
        )
      ) : (
        <LegalAgreementsPanel
          currentUser={currentUser}
          brandName={brandName}
          customDocuments={customDocuments}
          bundleVersion={bundleVersion}
          onAccepted={onLegalAccepted}
        />
      )}
    </div>
  );
};
