import React, { useEffect, useState } from 'react';
import {
  ClipboardList,
  Download,
  Eye,
  FileImage,
  FileText,
  Paperclip,
  Pencil,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ClientAnamnesisFile,
  ClientMedicalFileCategory,
  ClientProfile,
} from '../types';
import { apiRequest, getAuthToken } from '../utils/api';

interface ClientAnamnesisSectionProps {
  client: ClientProfile;
  editable?: boolean;
  onClientUpdated?: (updated: ClientProfile) => void;
}

const FILE_CATEGORY_LABELS: Record<ClientMedicalFileCategory, string> = {
  doctor_conclusion: 'Заключение врача',
  mri_scan: 'Снимок МРТ / КТ',
  xray: 'Рентген',
  ultrasound: 'УЗИ / обследование',
  analysis: 'Анализы',
  other: 'Документ',
};

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 КБ';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

function isPreviewableFile(file: ClientAnamnesisFile): boolean {
  const mime = (file.mimeType || '').toLowerCase();
  const ext = file.fileName.toLowerCase();
  return (
    mime.startsWith('image/') ||
    mime === 'application/pdf' ||
    /\.(jpg|jpeg|png|webp|gif|bmp|pdf)$/i.test(ext)
  );
}

export const ClientAnamnesisSection: React.FC<ClientAnamnesisSectionProps> = ({
  client,
  editable = true,
  onClientUpdated,
}) => {
  const [editingText, setEditingText] = useState(false);
  const [savingText, setSavingText] = useState(false);
  const [textError, setTextError] = useState('');

  const [goalDraft, setGoalDraft] = useState(client.goal || '');
  const [contraDraft, setContraDraft] = useState(client.contraindications || '');
  const [complaintsDraft, setComplaintsDraft] = useState(client.anamnesis?.complaints || '');
  const [historyDraft, setHistoryDraft] = useState(client.anamnesis?.medicalHistory || '');
  const [recommendationsDraft, setRecommendationsDraft] = useState(
    client.anamnesis?.doctorRecommendations || ''
  );

  // File upload form state
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileCategory, setFileCategory] = useState<ClientMedicalFileCategory>('doctor_conclusion');
  const [fileTitle, setFileTitle] = useState('');
  const [fileDocDate, setFileDocDate] = useState('');
  const [fileNotes, setFileNotes] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);
  const [fileError, setFileError] = useState('');

  // File list actions state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<{
    file: ClientAnamnesisFile;
    objectUrl: string;
  } | null>(null);

  useEffect(() => {
    setEditingText(false);
    setTextError('');
    setGoalDraft(client.goal || '');
    setContraDraft(client.contraindications || '');
    setComplaintsDraft(client.anamnesis?.complaints || '');
    setHistoryDraft(client.anamnesis?.medicalHistory || '');
    setRecommendationsDraft(client.anamnesis?.doctorRecommendations || '');
    setConfirmDeleteId(null);
    setFileError('');
  }, [
    client.id,
    client.goal,
    client.contraindications,
    client.anamnesis?.complaints,
    client.anamnesis?.medicalHistory,
    client.anamnesis?.doctorRecommendations,
  ]);

  useEffect(() => {
    return () => {
      if (previewState?.objectUrl) {
        URL.revokeObjectURL(previewState.objectUrl);
      }
    };
  }, [previewState]);

  const files = client.anamnesisFiles || [];

  const handleSaveAnamnesisText = async (e: React.FormEvent) => {
    e.preventDefault();
    setTextError('');
    setSavingText(true);
    try {
      const updated = await apiRequest<ClientProfile>(`/api/clients/${client.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          goal: goalDraft.trim(),
          contraindications: contraDraft.trim(),
          anamnesis: {
            complaints: complaintsDraft.trim(),
            medicalHistory: historyDraft.trim(),
            doctorRecommendations: recommendationsDraft.trim(),
          },
        }),
      });
      onClientUpdated?.(updated);
      setEditingText(false);
    } catch (err) {
      setTextError(err instanceof Error ? err.message : 'Не удалось сохранить анамнез');
    } finally {
      setSavingText(false);
    }
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setFileError('');
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setFileError('Файл слишком большой (максимум 12 МБ).');
      e.target.value = '';
      return;
    }
    setSelectedFile(file);
    if (!fileTitle.trim()) {
      setFileTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleUploadMedicalFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setFileError('Выберите файл (заключение врача, снимок МРТ, рентген и т.д.).');
      return;
    }
    setFileError('');
    setUploadingFile(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Не удалось прочитать выбранный файл'));
        reader.readAsDataURL(selectedFile);
      });

      const res = await apiRequest<{ file: ClientAnamnesisFile; client: ClientProfile }>(
        `/api/clients/${client.id}/anamnesis-files`,
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: selectedFile.name,
            mimeType: selectedFile.type || 'application/octet-stream',
            dataBase64,
            category: fileCategory,
            title: fileTitle.trim() || selectedFile.name,
            documentDate: fileDocDate || undefined,
            notes: fileNotes.trim() || undefined,
          }),
        }
      );
      if (res.client) {
        onClientUpdated?.(res.client);
      }
      setSelectedFile(null);
      setFileTitle('');
      setFileDocDate('');
      setFileNotes('');
      setShowUploadForm(false);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Не удалось загрузить файл');
    } finally {
      setUploadingFile(false);
    }
  };

  const fetchAuthorizedFileBlob = async (
    file: ClientAnamnesisFile,
    asDownload: boolean
  ): Promise<Blob> => {
    const token = getAuthToken();
    const res = await fetch(
      `/api/clients/${encodeURIComponent(client.id)}/anamnesis-files/${encodeURIComponent(file.id)}${
        asDownload ? '?download=1' : ''
      }`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }
    );
    if (!res.ok) {
      let msg = `Ошибка загрузки (${res.status})`;
      try {
        const data = (await res.json()) as { error?: string };
        if (data?.error) msg = data.error;
      } catch {
        // Ignore parse failure
      }
      throw new Error(msg);
    }
    return await res.blob();
  };

  const handleOpenPreview = async (file: ClientAnamnesisFile) => {
    setFileError('');
    setBusyFileId(file.id);
    try {
      const blob = await fetchAuthorizedFileBlob(file, false);
      const objectUrl = URL.createObjectURL(blob);
      setPreviewState((prev) => {
        if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
        return { file, objectUrl };
      });
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Не удалось открыть файл');
    } finally {
      setBusyFileId(null);
    }
  };

  const handleDownloadFile = async (file: ClientAnamnesisFile) => {
    setFileError('');
    setBusyFileId(file.id);
    try {
      const blob = await fetchAuthorizedFileBlob(file, true);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = file.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Не удалось скачать файл');
    } finally {
      setBusyFileId(null);
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    setFileError('');
    setDeletingFileId(fileId);
    try {
      const res = await apiRequest<{ ok: boolean; client?: ClientProfile }>(
        `/api/clients/${client.id}/anamnesis-files/${encodeURIComponent(fileId)}`,
        { method: 'DELETE' }
      );
      if (res.client) {
        onClientUpdated?.(res.client);
      } else {
        onClientUpdated?.({
          ...client,
          anamnesisFiles: (client.anamnesisFiles || []).filter((f) => f.id !== fileId),
        });
      }
      setConfirmDeleteId(null);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Не удалось удалить файл');
    } finally {
      setDeletingFileId(null);
    }
  };

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-cyan-600 shrink-0" />
          <div>
            <h3 className="font-display text-base font-semibold">Анамнез</h3>
            {client.anamnesis?.updatedAt && (
              <div className="text-[11px] text-slate-500 font-mono">
                Обновлён {client.anamnesis.updatedAt}
                {client.anamnesis.updatedByName ? ` · ${client.anamnesis.updatedByName}` : ''}
              </div>
            )}
          </div>
        </div>

        {editable && !editingText && (
          <button
            type="button"
            onClick={() => setEditingText(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5 text-cyan-600" />
            <span>Редактировать анамнез</span>
          </button>
        )}
      </div>

      {editingText ? (
        <form onSubmit={handleSaveAnamnesisText} className="space-y-3 pt-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Цель тренировок
              </label>
              <input
                type="text"
                value={goalDraft}
                onChange={(e) => setGoalDraft(e.target.value)}
                placeholder="Например: снятие боли в пояснице, восстановление осанки"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Ограничения и противопоказания
              </label>
              <input
                type="text"
                value={contraDraft}
                onChange={(e) => setContraDraft(e.target.value)}
                placeholder="Например: грыжа L4-L5, гипертония, запрет резкой тяги"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Жалобы и симптомы
            </label>
            <textarea
              rows={2}
              value={complaintsDraft}
              onChange={(e) => setComplaintsDraft(e.target.value)}
              placeholder="Боли, скованность, онемение, головные боли, когда возникают..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Перенесённые травмы, операции и диагнозы
              </label>
              <textarea
                rows={2}
                value={historyDraft}
                onChange={(e) => setHistoryDraft(e.target.value)}
                placeholder="МРТ-диагнозы, протрузии/грыжи, эндопротезы, травмы суставов..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Рекомендации врача и особые указания
              </label>
              <textarea
                rows={2}
                value={recommendationsDraft}
                onChange={(e) => setRecommendationsDraft(e.target.value)}
                placeholder="Допуск невролога/ортопеда, допустимая нагрузка, режим..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          {textError && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {textError}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingText(false);
                setTextError('');
                setGoalDraft(client.goal || '');
                setContraDraft(client.contraindications || '');
                setComplaintsDraft(client.anamnesis?.complaints || '');
                setHistoryDraft(client.anamnesis?.medicalHistory || '');
                setRecommendationsDraft(client.anamnesis?.doctorRecommendations || '');
              }}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={savingText}
              className="px-4 py-1.5 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              {savingText ? 'Сохранение...' : 'Сохранить анамнез'}
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-xs overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800">
            <div className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">Цель тренировок</div>
              <div className="font-medium text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                {client.goal || 'Не указана'}
              </div>
            </div>
            <div className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">Ограничения и противопоказания</div>
              <div
                className={`whitespace-pre-wrap ${
                  client.contraindications
                    ? 'font-medium text-amber-700 dark:text-amber-400'
                    : 'text-slate-500'
                }`}
              >
                {client.contraindications || 'Нет ограничений'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800">
            <div className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">Жалобы и симптомы</div>
              <div className="text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                {client.anamnesis?.complaints || 'Не заполнено'}
              </div>
            </div>
            <div className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">Травмы, операции, диагнозы</div>
              <div className="text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                {client.anamnesis?.medicalHistory || 'Не заполнено'}
              </div>
            </div>
            <div className="p-3.5 space-y-1">
              <div className="text-[11px] text-slate-500">Рекомендации врача</div>
              <div className="text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                {client.anamnesis?.doctorRecommendations || 'Не заполнено'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Medical Attachments: Doctor conclusions, MRI scans, X-rays, analyses */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <Paperclip className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Документы и файлы от клиента ({files.length})
            </span>
            <span className="text-slate-500 hidden sm:inline">
              · заключения врачей, снимки МРТ, рентген, анализы
            </span>
          </div>

          {editable && (
            <button
              type="button"
              onClick={() => {
                setFileError('');
                setShowUploadForm((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-cyan-600 text-white text-xs font-medium hover:opacity-90 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{showUploadForm ? 'Скрыть форму' : 'Прикрепить файл'}</span>
            </button>
          )}
        </div>

        {fileError && (
          <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {fileError}
          </div>
        )}

        {editable && showUploadForm && (
          <form
            onSubmit={handleUploadMedicalFile}
            className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Тип документа
                </label>
                <select
                  value={fileCategory}
                  onChange={(e) => setFileCategory(e.target.value as ClientMedicalFileCategory)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {(Object.keys(FILE_CATEGORY_LABELS) as ClientMedicalFileCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {FILE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Название документа
                </label>
                <input
                  type="text"
                  value={fileTitle}
                  onChange={(e) => setFileTitle(e.target.value)}
                  placeholder="Например: МРТ поясничного отдела"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Дата документа (опц.)
                </label>
                <input
                  type="date"
                  value={fileDocDate}
                  onChange={(e) => setFileDocDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Файл (JPG, PNG, PDF, DOC, DICOM · до 12 МБ)
                </label>
                <input
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,.txt,.dcm"
                  onChange={handleFilePicked}
                  className="w-full text-xs file:mr-2.5 file:px-3 file:py-1.5 file:rounded-lg file:border file:border-slate-300 dark:file:border-slate-700 file:bg-white dark:file:bg-slate-900 file:text-xs file:font-medium file:cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Комментарий для тренера (опц.)
                </label>
                <input
                  type="text"
                  value={fileNotes}
                  onChange={(e) => setFileNotes(e.target.value)}
                  placeholder="Ключевые выводы из заключения или снимка..."
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-[11px] text-slate-500 font-mono">
                {selectedFile
                  ? `Выбран: ${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                  : 'Файл не выбран'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowUploadForm(false);
                    setSelectedFile(null);
                    setFileError('');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={uploadingFile || !selectedFile}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
                >
                  {uploadingFile ? 'Сохранение...' : 'Сохранить файл'}
                </button>
              </div>
            </div>
          </form>
        )}

        {files.length > 0 ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {files.map((file) => {
              const isImg = (file.mimeType || '').startsWith('image/');
              const canPreview = isPreviewableFile(file);
              const isBusy = busyFileId === file.id;
              const isConfirming = confirmDeleteId === file.id;
              const isDelBusy = deletingFileId === file.id;

              return (
                <div
                  key={file.id}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {isImg ? (
                      <FileImage className="w-4 h-4 text-cyan-600 shrink-0 mt-0.5" />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {file.title || file.fileName}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-medium text-cyan-700 dark:text-cyan-400">
                          {FILE_CATEGORY_LABELS[file.category] || 'Документ'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[200px]">{file.fileName}</span>
                        {file.documentDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">от {file.documentDate}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatFileSize(file.sizeBytes)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          добавил {file.uploadedByName} ({file.uploadedAt})
                        </span>
                      </div>
                      {file.notes && (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                          {file.notes}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    {canPreview && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleOpenPreview(file)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                      >
                        <Eye className="w-3 h-3 text-cyan-600" />
                        <span>Открыть</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDownloadFile(file)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      <span>Скачать</span>
                    </button>
                    {editable &&
                      (isConfirming ? (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isDelBusy}
                            onClick={() => handleDeleteFile(file.id)}
                            className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-medium cursor-pointer disabled:opacity-50"
                          >
                            {isDelBusy ? '...' : 'Удалить'}
                          </button>
                          <button
                            type="button"
                            disabled={isDelBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] cursor-pointer"
                          >
                            Отмена
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(file.id)}
                          title="Удалить файл"
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-slate-500">
            Файлы от клиента (заключения врача, снимки МРТ, рентген, анализы) ещё не прикреплены.
          </div>
        )}
      </div>

      {/* Modal: File Preview (Image / PDF) */}
      {previewState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setPreviewState(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[90vh] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">
                  {previewState.file.title || previewState.file.fileName}
                </div>
                <div className="text-[11px] text-slate-500">
                  {FILE_CATEGORY_LABELS[previewState.file.category]} · {previewState.file.fileName}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadFile(previewState.file)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Скачать</span>
                </button>
                <button
                  type="button"
                  aria-label="Закрыть просмотр"
                  onClick={() => setPreviewState(null)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-950 p-3 flex items-center justify-center">
              {(previewState.file.mimeType || '').startsWith('image/') ||
              /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(previewState.file.fileName) ? (
                <img
                  src={previewState.objectUrl}
                  alt={previewState.file.title || previewState.file.fileName}
                  className="max-w-full max-h-[75vh] object-contain rounded-lg"
                />
              ) : (
                <iframe
                  src={previewState.objectUrl}
                  title={previewState.file.title || previewState.file.fileName}
                  className="w-full h-[75vh] rounded-lg bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
