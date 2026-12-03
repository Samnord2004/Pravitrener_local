import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Cpu,
  Dumbbell,
  HelpCircle,
  Scale,
  Search,
  Send,
  Smartphone,
  Users,
  Zap,
} from 'lucide-react';
import type { UserAccount, UserRole } from '../types';

interface FaqGuideViewProps {
  currentUser: UserAccount;
  brandName?: string;
  onNavigateTab?: (tabId: string) => void;
}

type GuideCategory =
  | 'all'
  | 'basics'
  | 'schedule'
  | 'session'
  | 'hardware'
  | 'crm'
  | 'messaging'
  | 'pwa';

interface GuideSection {
  id: string;
  number: string;
  category: Exclude<GuideCategory, 'all'>;
  categoryLabel: string;
  title: string;
  summary: string;
  roles: UserRole[];
  jumpTab?: { id: string; label: string; roles: UserRole[] };
  steps: { heading: string; text: string }[];
  tips?: string[];
}

interface FaqItem {
  id: string;
  category: Exclude<GuideCategory, 'all'>;
  categoryLabel: string;
  question: string;
  answer: string;
}

const ROLE_NAMES: Record<UserRole, string> = {
  owner: 'Владелец сети',
  admin: 'Администратор студии',
  trainer: 'Тренер',
  client: 'Клиент',
};

const CATEGORY_TABS: { id: GuideCategory; label: string }[] = [
  { id: 'all', label: 'Все разделы' },
  { id: 'basics', label: 'Начало работы' },
  { id: 'schedule', label: 'Записи и услуги' },
  { id: 'session', label: 'Сессия и лебёдка' },
  { id: 'hardware', label: 'Датчики и MYOblue' },
  { id: 'crm', label: 'Клиенты и база' },
  { id: 'messaging', label: 'Чаты и рассылки' },
  { id: 'pwa', label: 'PWA и Десктоп' },
];

const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'guide-basics',
    number: '01',
    category: 'basics',
    categoryLabel: 'Начало работы и интерфейс',
    title: 'Роли доступа, темы оформления и масштаб шрифта',
    summary:
      'Быстрый обзор рабочих пространств для владельца, администратора, тренера и клиента, а также индивидуальная настройка интерфейса.',
    roles: ['owner', 'admin', 'trainer', 'client'],
    jumpTab: { id: 'overview', label: 'Обзор и аналитика', roles: ['owner', 'admin'] },
    steps: [
      {
        heading: 'Переключение режима владельца и выбор студии',
        text: 'Владелец сети может переключить верхнюю кнопку в боковом меню между режимами «Владелец сети» и «Администратор студии», а также фильтровать аналитику и расписание по конкретной студии или по всей сети сразу.',
      },
      {
        heading: 'Размер шрифта на каждой вкладке (А− / % / А+)',
        text: 'В верхней панели справа от названия вкладки расположен регулятор масштаба шрифта. Вы можете отдельно увеличить или уменьшить текст для каждой вкладки от 75% до 150% — настройки автоматически сохраняются.',
      },
      {
        heading: 'Темы, цветовые палитры и сворачивание меню',
        text: 'В правом верхнем углу доступны 5 визуальных тем оформления (включая светлый и тёмный режим), а в разделе «Настройки» можно загрузить собственное фоновое изображение и отрегулировать его прозрачность. Боковое меню сворачивается кнопкой «Свернуть» для экономии места на экране.',
      },
    ],
    tips: [
      'Пункты приложений «Приложение тренера (PWA)» и «Кабинет клиента (PWA)» отделены чертой ниже основных вкладок владельца.',
      'Справочная информация «FAQ и инструкция» и «Юридические соглашения» вынесены в отдельный нижний блок меню.',
    ],
  },
  {
    id: 'guide-schedule',
    number: '02',
    category: 'schedule',
    categoryLabel: 'Расписание и абонементы',
    title: 'График тренеров, записи, онлайн-ссылка и абонементы',
    summary:
      'Как вести календарь смен, принимать онлайн-записи клиентов, применять промокоды и списывать занятия по абонементу.',
    roles: ['owner', 'admin', 'trainer'],
    jumpTab: { id: 'schedule', label: 'Расписание и записи', roles: ['owner', 'admin'] },
    steps: [
      {
        heading: 'Смены тренеров и календарь',
        text: 'Добавляйте рабочие смены инструкторов в выбранной студии. Свободные слоты сразу становятся доступны администратору и в публичной онлайн-записи клиентов. Существующие записи можно переносить перетаскиванием по сетке.',
      },
      {
        heading: 'Статусы записи, оплата и списание абонемента',
        text: 'В карточке записи фиксируется статус («Ожидает», «Подтверждена», «В процессе», «Завершена», «Отменена»), оплата и привязанный абонемент. После завершения тренировочной сессии остаток занятий в абонементе уменьшается автоматически.',
      },
      {
        heading: 'Генератор публичных ссылок и QR-код записи',
        text: 'Во вкладке «Рассылки и чаты» → «Онлайн-запись (ссылки)» можно сформировать персональную ссылку с предвыбранной студией, клиентом и промокодом, скачать QR-код для печати на ресепшене или отправить клиенту в мессенджер.',
      },
    ],
  },
  {
    id: 'guide-session',
    number: '03',
    category: 'session',
    categoryLabel: 'Тренировочная сессия и лебёдка',
    title: 'Рабочее пространство сессии, упражнения, силуэт и лебёдка 220 В',
    summary:
      'Настройка панелей монитора тренера, таймер, углы и стойки упражнений, работа с электрической лебёдкой 220 В и итоговый PDF-отчёт.',
    roles: ['owner', 'admin', 'trainer'],
    jumpTab: { id: 'session', label: 'Тренировочная сессия', roles: ['owner', 'admin', 'trainer'] },
    steps: [
      {
        heading: 'Моделирование экрана: сворачивание и изменение размеров блоков',
        text: 'Каждый блок сессии («Клиент сессии», «Управление таймером», «Упражнение», «Заметки тренера», «Интерактивный силуэт», «Датчики», «Целевая тяга», «Управление лебёдкой 220 В», «График тяги и пульса», «Замеры») можно свернуть кликом по заголовку, а границы между колонками и карточками свободно перетягиваются мышью.',
      },
      {
        heading: 'Выбор упражнения, стойки, углы и заметки',
        text: 'Выберите одиночное упражнение или готовую программу. При раскрытии обзора отображаются точные стойки, углы отведения ЛР / ПР / ЛН / ПН и методика выполнения. Все заметки тренера автосохраняются в отчёт тренировки.',
      },
      {
        heading: 'Целевая тяга и панель управления лебёдкой 220 В',
        text: 'Задайте допустимый диапазон тяги ползунком «Целевая тяга (кг)» с учётом ограничений выбранного упражнения. Панель лебёдки поддерживает команды «Подъём», «Стоп», «Плавный спуск», «Быстрый сброс», а также режим автоматического блокиратора — при достижении заданной тяги или срабатывании ограничителя система останавливает натяжение.',
      },
      {
        heading: 'Силуэт боли до/после и экспорт PDF',
        text: 'Отметьте проблемные зоны и балл напряжения на интерактивном силуэте до начала и после окончания занятия, проверьте график тяги/пульса и нажмите «Экспорт PDF» или «Завершить и сохранить сессию».',
      },
    ],
    tips: [
      'Для быстрой калибровки размеров достаточно дважды кликнуть по разделителю между панелями — они вернутся в исходное положение.',
      'В блоке пульса одновременно фиксируются минимальные и максимальные значения отдельно для текущего упражнения и для всей сессии.',
    ],
  },
  {
    id: 'guide-hardware',
    number: '04',
    category: 'hardware',
    categoryLabel: 'Оборудование BLE и миодатчики MYOblue-GUI',
    title: 'Подключение датчиков и выносная панель MYOblue-GUI на 2-й монитор',
    summary:
      'Работа с реальными датчиками (тензодатчики ESP32, Wahoo TICKR, тонометр BP-B05, весы Xiaomi Mi Scale 2) и 8-канальным миографом ELEMYO.',
    roles: ['owner', 'admin', 'trainer'],
    jumpTab: { id: 'equipment', label: 'Оборудование BLE', roles: ['owner', 'admin', 'trainer'] },
    steps: [
      {
        heading: 'Подключение оборудования во вкладке «Оборудование BLE»',
        text: 'Выберите доступный транспорт: Web Bluetooth, Web Serial (USB-кабель) или Штатный Bluetooth ОС (через десктопную или Android-оболочку). Поддерживаются 4-канальные тензодатчики ESP32, нагрудный пульсометр Wahoo, тонометр BP-B05, умные весы Xiaomi Mi Scale 2 и миограф ELEMYO MYOblue.',
      },
      {
        heading: 'Контрольная панель ELEMYO MYOblue-GUI (1–8 каналов, 1000 Гц)',
        text: 'Откройте панель MYOblue-GUI в «Оборудовании BLE» или внизу экрана тренировочной сессии. Доступны подключение через USB-приёмник (1 000 000 бод) или BLE, переключение количества датчиков (1–8), фильтры BANDPASS и BANDSTOP (50/60 Гц), RAW EMG / RECTIFICATION / ENVELOPE / RMS, пороги триггера со счётчиком сокращений, спектр БПФ 0–500 Гц, а также запись и воспроизведение файлов .txt и .bin.',
      },
      {
        heading: 'Полноэкранный режим и вывод на второй монитор',
        text: 'В шапке панели MYOblue-GUI нажмите «На весь экран» (выход по кнопке «Свернуть» или клавише Esc) либо «2-й монитор». Откроется самостоятельное окно с живой синхронизацией всех 1–8 графиков и фильтров в реальном времени; в десктоп-версии окно автоматически размещается на втором подключённом дисплее.',
      },
    ],
    tips: [
      'Нижний график в тренировочной сессии специально оставлен только под тягу лебёдки (кг) и пульс (уд/мин), чтобы не перегружать экран при работе с 4–8 миодатчиками — для них используется отдельное окно MYOblue-GUI.',
    ],
  },
  {
    id: 'guide-crm',
    number: '05',
    category: 'crm',
    categoryLabel: 'Клиенты, упражнения и программы',
    title: 'База клиентов, права тренера и библиотека упражнений',
    summary:
      'Ведение анкет и замеров антропометрии клиентов, защита контактов от выгрузки и настройка стоек/углов в упражнениях.',
    roles: ['owner', 'admin', 'trainer'],
    jumpTab: { id: 'clients', label: 'База клиентов', roles: ['owner', 'admin'] },
    steps: [
      {
        heading: 'Создание клиентов и защита контактных данных',
        text: 'Администратор, владелец и тренер могут заводить новых клиентов. Тренер видит контактные данные своих клиентов в карточке (при этом копирование и массовый экспорт клиентской базы для тренера заблокированы для защиты данных студии).',
      },
      {
        heading: 'Передача клиентов и замеры антропометрии',
        text: 'Клиента можно перевести к другому тренеру или в другую студию, а в его карте накапливаются все замеры роста, веса, давления и индекса массы тела до и после тренировок.',
      },
      {
        heading: 'Упражнения со стойками и углами и конструктор программ',
        text: 'В карточке упражнения задаются углы и номера стоек для каждой конечности, продолжительность, целевая нагрузка и медиаматериалы. Из упражнений собираются последовательные программы тренировок.',
      },
    ],
  },
  {
    id: 'guide-messaging',
    number: '06',
    category: 'messaging',
    categoryLabel: 'Рассылки и мессенджеры',
    title: 'Подключение Telegram, WhatsApp, MAX, VK, Email и чата тренера',
    summary:
      'Единое окно диалогов с клиентами, настройка ботов и SMTP, массовые рассылки по шаблонам и общение тренера.',
    roles: ['owner', 'admin', 'trainer'],
    jumpTab: { id: 'notifications', label: 'Рассылки и чаты', roles: ['owner', 'admin'] },
    steps: [
      {
        heading: 'Подключение каналов (Telegram, WhatsApp, MAX, VK, Email)',
        text: 'Перейдите в «Рассылки и чаты» → «Настройка Email и ботов». Внесите токены ботов Telegram, MAX, сообщества VK или параметры WhatsApp API и SMTP-сервера (Яндекс, Mail.ru, Gmail, Timeweb), скопируйте готовые Webhook URL.',
      },
      {
        heading: 'Диалоги, шаблоны рассылок и автопоздравления',
        text: 'Отвечайте на входящие сообщения клиентов из всех мессенджеров в одном окне, используйте переменные шаблонов ({{client_name}}, {{session_date}}, {{trainer_name}} и др.) и включайте автоматические поздравления с днём рождения.',
      },
      {
        heading: 'Общий чат и блог тренера',
        text: 'У тренера в боковом меню есть отдельный «Общий чат с клиентами» для оперативной переписки и раздел «Блог для соцсетей» для подготовки публикаций.',
      },
    ],
  },
  {
    id: 'guide-pwa',
    number: '07',
    category: 'pwa',
    categoryLabel: 'Кабинет клиента, PWA и Десктоп',
    title: 'Личный кабинет клиента, офлайн-режим и десктопная программа',
    summary:
      'Возможности клиентского портала, установка приложения на смартфон/ПК и проверка подтверждений юридических соглашений.',
    roles: ['owner', 'admin', 'trainer', 'client'],
    jumpTab: { id: 'client_portal', label: 'Кабинет клиента (PWA)', roles: ['client', 'owner'] },
    steps: [
      {
        heading: 'Возможности кабинета клиента',
        text: 'Клиент видит свои предстоящие записи, остаток занятий по абонементу, динамику антропометрии и отчёты тренировок, может самостоятельно записаться на удобное время, поставить оценку студии/тренеру и написать в чат.',
      },
      {
        heading: 'Установка PWA и десктопной версии',
        text: 'В шапке доступна кнопка установки веб-приложения (PWA) на телефон или компьютер с кэшированием данных при обрыве связи. Для залов доступна отдельная десктопная сборка (Windows / macOS) со встроенным локальным сервером, нативным Bluetooth и поддержкой второго монитора.',
      },
      {
        heading: 'Юридические соглашения и журнал прочтения',
        text: 'При первом входе каждый администратор, тренер и клиент ознакамливается с пакетом юридических документов и подтверждает прочтение — уведомление сразу поступает во вкладку «Юридические соглашения» владельца, где владелец может также редактировать тексты любых соглашений.',
      },
    ],
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-1',
    category: 'hardware',
    categoryLabel: 'Датчики и MYOblue',
    question: 'Как вывести графики миодатчиков на второй монитор или во весь экран?',
    answer:
      'Разверните или посмотрите на заголовок панели «Контрольная панель MYOblue-GUI» (во вкладке «Оборудование BLE» или внизу экрана тренировочной сессии). Нажмите кнопку «На весь экран» для разворачивания поверх окна (выход по клавише Esc) либо кнопку «2-й монитор» — откроется отдельное окно с живой синхронизацией 1–8 каналов. В десктоп-версии оно автоматически открывается на втором подключённом дисплее.',
  },
  {
    id: 'faq-2',
    category: 'hardware',
    categoryLabel: 'Датчики и MYOblue',
    question: 'Почему на нижнем графике тренировочной сессии нет линий 4–8 миодатчиков?',
    answer:
      'Нижний график в тренировочной сессии показывает только общую тягу лебёдки (кг), порог целевой тяги и кривую пульса (уд/мин). При одновременной работе с 4–8 миодатчиками мелкие графики в общей сетке нечитаемы, поэтому для миографии выделена полноразмерная панель MYOblue-GUI с фильтрами, БПФ и выводом на отдельный экран.',
  },
  {
    id: 'faq-3',
    category: 'hardware',
    categoryLabel: 'Датчики и MYOblue',
    question: 'Браузер не видит BLE-датчик или пишет, что Bluetooth заблокирован — что делать?',
    answer:
      'Убедитесь, что датчик заряжен, включён и не занят другим приложением на телефоне (особенно для пульсометра и весов). В браузере Chrome/Edge Web Bluetooth работает по HTTPS или на localhost. Если окно открыто внутри встроенного превью с ограничением прав, откройте сайт в отдельной вкладке браузера либо воспользуйтесь десктоп-версией / «Штатным BT» / USB-подключением.',
  },
  {
    id: 'faq-4',
    category: 'session',
    categoryLabel: 'Сессия и лебёдка',
    question: 'Как настроить блокировку тяги при работе с электрической лебёдкой 220 В?',
    answer:
      'В правой колонке тренировочной сессии задайте нужное значение ползунком «Целевая тяга (кг)» — ограничения упражнения при этом отображаются прямо под ним. На панели лебёдки включите режим автоблокировки по целевой тяге: как только суммарная нагрузка с тензодатчиков достигает порога, контроллер автоматически прекращает подъём. Для экстренного снятия нагрузки используйте кнопку «Быстрый сброс» или «СТОП».',
  },
  {
    id: 'faq-5',
    category: 'session',
    categoryLabel: 'Сессия и лебёдка',
    question: 'Как убрать ненужные карточки с экрана во время тренировки?',
    answer:
      'Кликните по заголовку любой карточки («Клиент сессии», «Таймер», «Упражнение», «Заметки», «Силуэт», «Датчики», «Целевая тяга», «Лебёдка», «График», «Замеры») — она свернётся в компактную строку, освободив место остальным. Дополнительно потяните мышью за разделитель между колонками, чтобы изменить ширину и высоту областей.',
  },
  {
    id: 'faq-6',
    category: 'basics',
    categoryLabel: 'Начало работы',
    question: 'Мелкий или слишком крупный текст на одной из вкладок — как изменить?',
    answer:
      'В верхней строке справа от заголовка текущей вкладки нажмите кнопки «А−» или «А+» (либо кликните по проценту для сброса на 100%). Масштаб запоминается отдельно для каждой вкладки — например, можно сделать крупнее только тренировочную сессию или расписание.',
  },
  {
    id: 'faq-7',
    category: 'crm',
    categoryLabel: 'Клиенты и база',
    question: 'Почему тренер не может скопировать или выгрузить базу контактов?',
    answer:
      'По правилам безопасности студии тренер имеет полный доступ к просмотру контактных данных своих клиентов внутри карточки, а также может создавать новых клиентов и вести их замеры, однако копирование и экспорт списка телефонов/почт технически ограничены для защиты клиентской базы от выгрузки.',
  },
  {
    id: 'faq-8',
    category: 'pwa',
    categoryLabel: 'PWA и Десктоп',
    question: 'Где хранятся юридические соглашения и как подтвердить прочтение?',
    answer:
      'Все актуальные юридические документы вынесены в отдельную вкладку бокового меню «Юридические соглашения». Администраторы, тренеры и клиенты могут в любой момент перечитать тексты и подтвердить согласие, а владелец — отредактировать формулировки и просмотреть журнал уведомлений о прочтении.',
  },
];

export const FaqGuideView: React.FC<FaqGuideViewProps> = ({
  currentUser,
  brandName = 'ЭТАЛОН ПРАВИЛО',
  onNavigateTab,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<GuideCategory>('all');
  const [onlyMyRole, setOnlyMyRole] = useState(false);
  const [openSectionIds, setOpenSectionIds] = useState<Record<string, boolean>>({
    'guide-basics': true,
    'guide-session': true,
    'guide-hardware': true,
  });
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    'faq-1': true,
  });

  const normalizedQuery = search.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    return GUIDE_SECTIONS.filter((sec) => {
      if (onlyMyRole && !sec.roles.includes(currentUser.role)) return false;
      if (category !== 'all' && sec.category !== category) return false;
      if (!normalizedQuery) return true;
      const haystack = [
        sec.title,
        sec.summary,
        sec.categoryLabel,
        ...sec.steps.map((s) => `${s.heading} ${s.text}`),
        ...(sec.tips || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [onlyMyRole, currentUser.role, category, normalizedQuery]);

  const filteredFaq = useMemo(() => {
    return FAQ_ITEMS.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!normalizedQuery) return true;
      return `${item.question} ${item.answer} ${item.categoryLabel}`
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [category, normalizedQuery]);

  const toggleSection = (id: string) => {
    setOpenSectionIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAll = () => {
    const nextSec: Record<string, boolean> = {};
    filteredSections.forEach((s) => {
      nextSec[s.id] = true;
    });
    setOpenSectionIds(nextSec);

    const nextFaq: Record<string, boolean> = {};
    filteredFaq.forEach((f) => {
      nextFaq[f.id] = true;
    });
    setOpenFaqIds(nextFaq);
  };

  const collapseAll = () => {
    setOpenSectionIds({});
    setOpenFaqIds({});
  };

  const getCategoryIcon = (cat: GuideSection['category']) => {
    switch (cat) {
      case 'basics':
        return BookOpen;
      case 'schedule':
        return CalendarClock;
      case 'session':
        return Activity;
      case 'hardware':
        return Cpu;
      case 'crm':
        return Users;
      case 'messaging':
        return Send;
      case 'pwa':
        return Smartphone;
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b st-border">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl st-accent-soft flex items-center justify-center shrink-0">
            <HelpCircle className="w-5 h-5 st-accent-text" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold">
              FAQ и подробная инструкция по приложению
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs st-muted mt-0.5">
              <span>{brandName}</span>
              <span aria-hidden="true">·</span>
              <span>Ваша роль: {ROLE_NAMES[currentUser.role]}</span>
              <span aria-hidden="true">·</span>
              <span>Разделов руководства: {GUIDE_SECTIONS.length}</span>
              <span aria-hidden="true">·</span>
              <span>Ответов FAQ: {FAQ_ITEMS.length}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={expandAll}
            className="px-3 py-1.5 rounded-lg border st-border st-surface text-xs font-medium hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            Развернуть всё
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="px-3 py-1.5 rounded-lg border st-border st-surface text-xs font-medium hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            Свернуть всё
          </button>
        </div>
      </div>

      {/* Search + Filters */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 st-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по инструкции и вопросам (например: лебёдка, MYOblue, 2-й монитор, расписание, мессенджеры)..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border st-border st-surface text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
            />
          </div>

          <button
            type="button"
            onClick={() => setOnlyMyRole((v) => !v)}
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
              onlyMyRole
                ? 'st-accent-soft border-current font-semibold'
                : 'st-border st-surface st-muted hover:opacity-90'
            }`}
          >
            {onlyMyRole ? `Показано для роли: ${ROLE_NAMES[currentUser.role]}` : 'Только для моей роли'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl st-surface-muted border st-border">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                category === tab.id
                  ? 'st-surface shadow-xs font-semibold'
                  : 'st-muted hover:opacity-90'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Start Cards Row */}
      {!normalizedQuery && category === 'all' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              icon: Dumbbell,
              title: '1. Подготовка и расписание',
              desc: 'Настройте смены тренеров, проверьте услуги и запишите клиента на занятие.',
              tabId: currentUser.role === 'trainer' ? 'trainer_schedule' : currentUser.role === 'client' ? 'client_portal' : 'schedule',
            },
            {
              icon: Cpu,
              title: '2. Подключение датчиков',
              desc: 'Подключите тензодатчики, пульсометр, весы или 4–8 миодатчиков MYOblue.',
              tabId: currentUser.role === 'client' ? '' : 'equipment',
            },
            {
              icon: Zap,
              title: '3. Проведение сессии',
              desc: 'Управляйте таймером, углами стоек и лебёдкой 220 В, ведите заметки и PDF-отчёт.',
              tabId: currentUser.role === 'client' ? '' : 'session',
            },
            {
              icon: Scale,
              title: '4. Соглашения и правила',
              desc: 'Просматривайте юридические соглашения и подтверждения о прочтении.',
              tabId: 'legal_docs',
            },
          ].map((card) => {
            const Icon = card.icon;
            const canJump = Boolean(card.tabId && onNavigateTab);
            return (
              <div
                key={card.title}
                className="rounded-xl st-surface border st-border p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <Icon className="w-4 h-4 st-accent-text" />
                  <h3 className="text-xs sm:text-sm font-semibold">{card.title}</h3>
                  <p className="text-xs st-muted leading-relaxed">{card.desc}</p>
                </div>
                {canJump && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.(card.tabId)}
                    className="inline-flex items-center gap-1 text-xs font-semibold st-accent-text hover:underline cursor-pointer self-start"
                  >
                    <span>Перейти в раздел</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Detailed User Manual Sections */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold">
            Подробная инструкция по разделам ({filteredSections.length})
          </h3>
        </div>

        {filteredSections.length === 0 ? (
          <div className="rounded-xl st-surface border st-border p-8 text-center text-xs st-muted">
            По вашему запросу разделы инструкции не найдены. Попробуйте очистить поиск или переключить фильтр.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSections.map((sec) => {
              const isOpen = Boolean(openSectionIds[sec.id] || normalizedQuery);
              const Icon = getCategoryIcon(sec.category);
              const canJump = Boolean(
                sec.jumpTab &&
                  onNavigateTab &&
                  sec.jumpTab.roles.includes(currentUser.role)
              );

              return (
                <article
                  key={sec.id}
                  className="rounded-xl st-surface border st-border overflow-hidden"
                >
                  <div className="p-4 sm:p-5 flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleSection(sec.id)}
                      className="flex-1 text-left flex items-start gap-3 min-w-0 cursor-pointer group"
                    >
                      <div className="w-8 h-8 rounded-lg st-surface-muted border st-border flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-4 h-4 st-accent-text" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] st-muted">
                          <span className="font-mono font-semibold st-accent-text">
                            {sec.number}.
                          </span>
                          <span>{sec.categoryLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Доступ: {sec.roles.map((r) => ROLE_NAMES[r]).join(', ')}
                          </span>
                        </div>
                        <h4 className="font-display text-sm sm:text-base font-bold group-hover:opacity-80">
                          {sec.title}
                        </h4>
                        <p className="text-xs st-muted leading-relaxed">{sec.summary}</p>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {canJump && sec.jumpTab && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab?.(sec.jumpTab!.id)}
                          className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border st-border st-surface-muted text-[11px] font-medium hover:opacity-90 cursor-pointer whitespace-nowrap"
                        >
                          <span>{sec.jumpTab.label}</span>
                          <ArrowUpRight className="w-3 h-3 st-accent-text" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleSection(sec.id)}
                        aria-label={isOpen ? 'Свернуть раздел' : 'Развернуть раздел'}
                        className="p-1.5 rounded-lg border st-border st-surface-muted cursor-pointer"
                      >
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 st-muted" />
                        ) : (
                          <ChevronDown className="w-4 h-4 st-muted" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-5 pt-3 border-t st-border space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {sec.steps.map((step, idx) => (
                          <div key={step.heading} className="space-y-1">
                            <div className="text-xs font-semibold">
                              {idx + 1}. {step.heading}
                            </div>
                            <p className="text-xs st-muted leading-relaxed">{step.text}</p>
                          </div>
                        ))}
                      </div>

                      {sec.tips && sec.tips.length > 0 && (
                        <div className="pt-3 border-t st-border space-y-1.5">
                          <div className="text-[11px] font-semibold st-accent-text">
                            Практические рекомендации
                          </div>
                          {sec.tips.map((tip) => (
                            <p key={tip} className="text-xs st-muted leading-relaxed">
                              — {tip}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Frequently Asked Questions */}
      <section className="space-y-3 pt-2">
        <h3 className="font-display text-base font-bold">
          Частые вопросы и решение проблем (FAQ · {filteredFaq.length})
        </h3>

        {filteredFaq.length === 0 ? (
          <div className="rounded-xl st-surface border st-border p-6 text-center text-xs st-muted">
            Вопросов по выбранному запросу не найдено.
          </div>
        ) : (
          <div className="rounded-xl st-surface border st-border divide-y st-border overflow-hidden">
            {filteredFaq.map((item) => {
              const isOpen = Boolean(openFaqIds[item.id] || normalizedQuery);
              return (
                <div key={item.id}>
                  <button
                    type="button"
                    onClick={() => toggleFaq(item.id)}
                    className="w-full px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:opacity-90 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] st-muted">{item.categoryLabel}</div>
                      <div className="text-xs sm:text-sm font-semibold">{item.question}</div>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 st-muted shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 st-muted shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-4 text-xs sm:text-sm st-muted leading-relaxed">
                      {item.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
