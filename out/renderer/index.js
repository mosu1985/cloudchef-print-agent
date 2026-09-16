// 🌐 Локализация: словарь приходит из main через IPC (get-i18n / locale-changed)
let i18n = { locale: 'ru', messages: {}, fallback: {} };
function lookupMessage(messages, key) {
    let node = messages;
    for (const part of key.split('.')) {
        if (node === undefined || typeof node === 'string')
            return undefined;
        node = node[part];
    }
    return typeof node === 'string' ? node : undefined;
}
function t(key, vars) {
    const template = lookupMessage(i18n.messages, key) ?? lookupMessage(i18n.fallback, key) ?? key;
    if (!vars)
        return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
}
// Статические тексты index.html размечены data-i18n="ключ"
function applyStaticTranslations() {
    document.documentElement.lang = i18n.locale;
    document.querySelectorAll('[data-i18n]').forEach(element => {
        const key = element.dataset.i18n;
        if (key && (lookupMessage(i18n.messages, key) ?? lookupMessage(i18n.fallback, key)) !== undefined) {
            element.textContent = t(key);
        }
    });
}
// 📱 Класс управления приложением
class PrintAgentApp {
    constructor() {
        this.settings = null;
        this.connectionStatus = 'disconnected';
        this.printers = [];
        this.selectedPrinter = '';
        this.printLabels = [];
        this.autoScroll = true;
        this.updateState = null;
        // 🖨️ Настройки сдвига печати
        this.horizontalOffset = 0; // + вправо, - влево (в мм)
        this.verticalOffset = 0; // + вверх, - вниз (в мм)
        this.init();
    }
    async init() {
        // Загрузка словаря — до всех остальных текстов
        await this.loadI18n();
        // Загрузка версии приложения
        await this.loadAppVersion();
        // Загрузка настроек
        await this.loadSettings();
        // Загрузка статуса подключения
        await this.loadConnectionStatus();
        // Загрузка принтеров
        await this.loadPrinters();
        // Инициализация монитора этикеток
        this.initLabelMonitor();
        // Настройка обработчиков событий
        this.setupEventListeners();
        // Настройка слушателей от main процесса
        this.setupMainProcessListeners();
    }
    async loadI18n() {
        try {
            i18n = await window.electronAPI.getI18n();
        }
        catch (error) {
            console.error('Failed to load i18n dictionary:', error);
        }
        applyStaticTranslations();
        // Язык ресторана пришёл с заданием печати — перерисовываем интерфейс
        window.electronAPI.onLocaleChanged((payload) => {
            i18n = payload;
            this.refreshTranslations();
        });
    }
    refreshTranslations() {
        applyStaticTranslations();
        this.updateConnectionStatusUI();
        this.updatePrintersUI();
        this.updateLabelMonitorUI();
        this.updateAutoScrollButton();
        this.updateOffsetInputs();
        this.renderUpdateStatus();
        const restaurantCodeInput = document.getElementById('restaurant-code');
        if (restaurantCodeInput) {
            this.updateRestaurantCodeHelper(restaurantCodeInput.value);
        }
        this.updateAgentTokenHelper();
    }
    async loadAppVersion() {
        try {
            const version = await window.electronAPI.getAppVersion();
            const versionElement = document.getElementById('app-version');
            if (versionElement) {
                versionElement.textContent = `v${version}`;
            }
            // 📦 Отображаем версию во вкладке "Обновления"
            const currentVersionElement = document.getElementById('current-version');
            if (currentVersionElement) {
                currentVersionElement.textContent = `v${version}`;
            }
        }
        catch (error) {
            // Используем alert для ошибок в renderer процессе
            this.showNotification(t('app.versionLoadError'), 'error');
        }
    }
    async loadSettings() {
        try {
            this.settings = await window.electronAPI.getSettings();
            this.updateSettingsUI();
        }
        catch (error) {
            this.showNotification(t('app.settingsLoadError'), 'error');
        }
    }
    async loadConnectionStatus() {
        try {
            const status = await window.electronAPI.getConnectionStatus();
            this.connectionStatus = status.status;
            this.updateConnectionStatusUI();
        }
        catch (error) {
            this.showNotification(t('app.statusLoadError'), 'error');
        }
    }
    async loadPrinters() {
        try {
            this.printers = await window.electronAPI.getPrinters();
            this.updatePrintersUI();
        }
        catch (error) {
            this.showNotification(t('app.printersLoadError'), 'error');
        }
    }
    setupEventListeners() {
        // Навигация по вкладкам
        document.querySelectorAll('[data-tab]').forEach(button => {
            button.addEventListener('click', (e) => {
                // currentTarget: клик может прийти во вложенный <span> с текстом или иконкой
                const target = e.currentTarget;
                const tabName = target.getAttribute('data-tab');
                if (tabName) {
                    this.switchTab(tabName);
                }
            });
        });
        // Управление окном
        const minimizeBtn = document.getElementById('minimize-btn');
        if (minimizeBtn) {
            minimizeBtn.addEventListener('click', () => {
                window.electronAPI.minimizeToTray();
            });
        }
        // Подключение
        const connectBtn = document.getElementById('connect-btn');
        if (connectBtn) {
            connectBtn.addEventListener('click', () => this.handleConnect());
        }
        const disconnectBtn = document.getElementById('disconnect-btn');
        if (disconnectBtn) {
            disconnectBtn.addEventListener('click', () => this.handleDisconnect());
        }
        // Принтеры
        const refreshPrintersBtn = document.getElementById('refresh-printers-btn');
        if (refreshPrintersBtn) {
            refreshPrintersBtn.addEventListener('click', () => this.loadPrinters());
        }
        // Настройки
        const saveSettingsBtn = document.getElementById('save-settings-btn');
        if (saveSettingsBtn) {
            saveSettingsBtn.addEventListener('click', () => this.handleSaveSettings());
        }
        // Обновления
        const checkUpdatesBtn = document.getElementById('check-updates-btn');
        if (checkUpdatesBtn) {
            checkUpdatesBtn.addEventListener('click', () => this.handleCheckUpdates());
        }
        // Логи
        const openLogsBtn = document.getElementById('open-logs-btn');
        if (openLogsBtn) {
            openLogsBtn.addEventListener('click', () => {
                window.electronAPI.openLogs();
            });
        }
        const clearLogsBtn = document.getElementById('clear-logs-btn');
        if (clearLogsBtn) {
            clearLogsBtn.addEventListener('click', async () => {
                if (confirm(t('logs.confirmClear'))) {
                    try {
                        const result = await window.electronAPI.clearLogs();
                        if (result && result.success) {
                            alert(t('logs.cleared'));
                        }
                        else {
                            alert(t('logs.clearError', { error: result.error || t('errors.unknown') }));
                        }
                    }
                    catch (error) {
                        alert(t('logs.clearError', { error: String(error) }));
                    }
                }
            });
        }
        // Код ресторана - автоформатирование
        const restaurantCodeInput = document.getElementById('restaurant-code');
        if (restaurantCodeInput) {
            restaurantCodeInput.addEventListener('input', (e) => {
                const target = e.target;
                const cleaned = target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                target.value = cleaned.substring(0, 8);
                this.updateRestaurantCodeHelper(cleaned);
            });
        }
        // 🔑 Токен агента - обработка вставки
        const agentTokenInput = document.getElementById('agent-token');
        if (agentTokenInput) {
            agentTokenInput.addEventListener('input', (e) => {
                const target = e.target;
                const token = target.value.trim();
                // Сохраняем токен автоматически при вставке
                if (token && token.startsWith('agent_')) {
                    this.saveSettings({ agentToken: token });
                    const helper = document.getElementById('agent-token-helper');
                    if (helper) {
                        helper.textContent = t('connection.tokenSaved');
                        helper.style.color = '#48bb78';
                    }
                }
            });
            // Разрешаем редактирование для вставки токена
            agentTokenInput.removeAttribute('readonly');
        }
        // Монитор этикеток
        const autoScrollBtn = document.getElementById('auto-scroll-btn');
        if (autoScrollBtn) {
            autoScrollBtn.addEventListener('click', () => this.toggleAutoScroll());
        }
        const clearLabelsBtn = document.getElementById('clear-labels-btn');
        if (clearLabelsBtn) {
            clearLabelsBtn.addEventListener('click', () => this.clearLabelHistory());
        }
        // 🖨️ Кнопки настройки сдвига
        const horizontalDecreaseBtn = document.getElementById('horizontal-decrease-btn');
        if (horizontalDecreaseBtn) {
            horizontalDecreaseBtn.addEventListener('click', () => this.adjustOffset('horizontal', -0.2));
        }
        const horizontalIncreaseBtn = document.getElementById('horizontal-increase-btn');
        if (horizontalIncreaseBtn) {
            horizontalIncreaseBtn.addEventListener('click', () => this.adjustOffset('horizontal', 0.2));
        }
        const verticalDecreaseBtn = document.getElementById('vertical-decrease-btn');
        if (verticalDecreaseBtn) {
            verticalDecreaseBtn.addEventListener('click', () => this.adjustOffset('vertical', -0.2));
        }
        const verticalIncreaseBtn = document.getElementById('vertical-increase-btn');
        if (verticalIncreaseBtn) {
            verticalIncreaseBtn.addEventListener('click', () => this.adjustOffset('vertical', 0.2));
        }
    }
    setupMainProcessListeners() {
        // Изменение статуса подключения
        window.electronAPI.onConnectionStatusChanged((status) => {
            this.connectionStatus = status;
            this.updateConnectionStatusUI();
        });
        // Получение задания на печать
        console.log('🔧 RENDERER: Настройка обработчика onPrintJobReceived...');
        document.title = '🔧 RENDERER: handler ready';
        window.electronAPI.onPrintJobReceived((job) => {
            console.log('📨 RENDERER: IPC событие получено!', job);
            document.title = `📨 RENDERER: job ${job.jobId}`;
            // Показываем уведомление с правильными полями (автоматически закрывается)
            this.showNotification(t('labels.received', { product: job.labelData.category, chef: job.labelData.preparerName }), 'info');
            this.handlePrintJob(job);
        });
        // Обновления приложения
        window.electronAPI.onUpdateAvailable(() => {
            this.showNotification(t('updates.availableToast'), 'info');
            this.setUpdateState('available');
            // Показываем прогресс-бар
            const progressContainer = document.getElementById('download-progress-container');
            if (progressContainer) {
                progressContainer.style.display = 'block';
            }
        });
        // 📊 Прогресс загрузки обновления
        window.electronAPI.onDownloadProgress((progress) => {
            const progressBar = document.getElementById('download-progress-bar');
            const progressText = document.getElementById('download-progress-text');
            const speedText = document.getElementById('download-speed');
            if (progressBar) {
                progressBar.style.width = `${progress.percent}%`;
            }
            if (progressText) {
                progressText.textContent = `${progress.percent}%`;
            }
            if (speedText) {
                const speedMB = (progress.bytesPerSecond / 1024 / 1024).toFixed(2);
                const transferredMB = (progress.transferred / 1024 / 1024).toFixed(2);
                const totalMB = (progress.total / 1024 / 1024).toFixed(2);
                speedText.textContent = t('updates.downloadProgress', { transferred: transferredMB, total: totalMB, speed: speedMB });
            }
        });
        window.electronAPI.onUpdateDownloaded(() => {
            this.showNotification(t('updates.downloadedToast'), 'success');
            // Скрываем прогресс-бар
            const progressContainer = document.getElementById('download-progress-container');
            if (progressContainer) {
                progressContainer.style.display = 'none';
            }
            this.setUpdateState('downloaded');
        });
        // 🔍 Обновление не найдено
        window.electronAPI.onUpdateNotAvailable(() => {
            this.setUpdateState('upToDate');
        });
    }
    setUpdateState(state) {
        this.updateState = state;
        this.renderUpdateStatus();
    }
    renderUpdateStatus() {
        const updateStatus = document.getElementById('update-status');
        if (!updateStatus || !this.updateState)
            return;
        switch (this.updateState) {
            case 'checking':
                updateStatus.innerHTML = `
          <div class="status-indicator" style="background: rgba(102, 126, 234, 0.1); color: #667eea; border-color: rgba(102, 126, 234, 0.2);">
            <span>🔍</span>
            <span>${t('updates.checking')}</span>
          </div>
        `;
                break;
            case 'available':
                updateStatus.innerHTML = `
          <div class="status-indicator" style="background: rgba(54, 162, 235, 0.1); color: #3498db; border-color: rgba(54, 162, 235, 0.2);">
            <span>🔍</span>
            <span>${t('updates.available')}</span>
          </div>
        `;
                break;
            case 'downloaded': {
                updateStatus.innerHTML = `
          <div class="status-indicator status-connected">
            <span>✅</span>
            <span>${t('updates.downloaded')}</span>
          </div>
          <button class="btn btn-primary" id="restart-and-update-btn" style="margin-top: 12px;">
            <span>🔄</span>
            ${t('updates.restartAndUpdate')}
          </button>
        `;
                const restartBtn = document.getElementById('restart-and-update-btn');
                if (restartBtn) {
                    restartBtn.addEventListener('click', () => {
                        window.electronAPI.restartAndUpdate();
                    });
                }
                break;
            }
            case 'upToDate':
                updateStatus.innerHTML = `
          <div class="status-indicator status-connected">
            <span>✅</span>
            <span>${t('updates.upToDate')}</span>
          </div>
        `;
                break;
            case 'error':
                updateStatus.innerHTML = `
          <div class="status-indicator status-error">
            <span>❌</span>
            <span>${t('updates.checkFailed')}</span>
          </div>
        `;
                break;
        }
    }
    switchTab(tabName) {
        // Убираем активный класс со всех вкладок
        document.querySelectorAll('.nav-link').forEach(link => {
            link.classList.remove('active');
        });
        document.querySelectorAll('.tab-content').forEach(content => {
            content.classList.remove('active');
        });
        // Добавляем активный класс к выбранной вкладке
        const activeLink = document.querySelector(`[data-tab="${tabName}"]`);
        const activeContent = document.getElementById(`${tabName}-tab`);
        if (activeLink && activeContent) {
            activeLink.classList.add('active');
            activeContent.classList.add('active');
        }
    }
    updateSettingsUI() {
        if (!this.settings)
            return;
        // Код ресторана
        const restaurantCodeInput = document.getElementById('restaurant-code');
        if (restaurantCodeInput) {
            const formatted = (this.settings.restaurantCode || '').toUpperCase();
            restaurantCodeInput.value = formatted;
            this.updateRestaurantCodeHelper(formatted);
        }
        // 🔑 Токен агента
        const agentTokenInput = document.getElementById('agent-token');
        if (agentTokenInput) {
            const tokenValue = this.settings.agentToken || '';
            agentTokenInput.value = tokenValue;
            this.updateAgentTokenHelper();
        }
        // Чекбоксы
        const autoLaunchCheckbox = document.getElementById('auto-launch');
        if (autoLaunchCheckbox) {
            autoLaunchCheckbox.checked = this.settings.autoLaunch;
        }
        const minimizeToTrayCheckbox = document.getElementById('minimize-to-tray');
        if (minimizeToTrayCheckbox) {
            minimizeToTrayCheckbox.checked = this.settings.minimizeToTray;
        }
        const notificationsCheckbox = document.getElementById('notifications');
        if (notificationsCheckbox) {
            notificationsCheckbox.checked = this.settings.notifications;
        }
        // Выбранный принтер
        this.selectedPrinter = this.settings.selectedPrinter;
        // 🖨️ Настройки сдвига
        this.horizontalOffset = this.settings.labelOffsetHorizontal || 0;
        this.verticalOffset = this.settings.labelOffsetVertical || 0;
        this.updateOffsetInputs();
    }
    updateRestaurantCodeHelper(code) {
        const helper = document.getElementById('restaurant-code-helper');
        if (helper) {
            helper.textContent = code.length === 8
                ? t('connection.codeValid')
                : t('connection.codeRemaining', { count: Math.max(0, 8 - code.length) });
        }
    }
    updateAgentTokenHelper() {
        const helper = document.getElementById('agent-token-helper');
        if (!helper || !this.settings)
            return;
        if (this.settings.agentToken) {
            helper.textContent = t('connection.tokenSet');
            helper.style.color = '#48bb78';
        }
        else {
            helper.textContent = t('connection.tokenMissing');
            helper.style.color = '#f6ad55';
        }
    }
    updateConnectionStatusUI() {
        const statusElement = document.getElementById('connection-status');
        if (!statusElement)
            return;
        // Очищаем предыдущие классы
        statusElement.className = 'status-indicator';
        let icon = '';
        let text = '';
        let statusClass = '';
        switch (this.connectionStatus) {
            case 'connected':
                icon = '🟢';
                text = t('connectionStatus.connected');
                statusClass = 'status-connected';
                break;
            case 'server-connected':
                icon = '🟢';
                text = t('connectionStatus.serverConnected');
                statusClass = 'status-connected';
                break;
            case 'reconnecting':
                icon = '🟡';
                text = t('connectionStatus.reconnecting');
                statusClass = 'status-disconnected';
                break;
            case 'disconnected':
                icon = '🔴';
                text = t('connectionStatus.disconnected');
                statusClass = 'status-disconnected';
                break;
            case 'error':
                icon = '❌';
                text = t('connectionStatus.error');
                statusClass = 'status-error';
                break;
            default:
                icon = '⚪';
                text = t('connectionStatus.unknown');
                statusClass = 'status-disconnected';
        }
        statusElement.className = `status-indicator ${statusClass}`;
        statusElement.innerHTML = `<span>${icon}</span><span>${text}</span>`;
    }
    updatePrintersUI() {
        const printerList = document.getElementById('printer-list');
        if (!printerList)
            return;
        printerList.innerHTML = '';
        if (this.printers.length === 0) {
            printerList.innerHTML = `
        <li style="text-align: center; padding: 20px; color: #718096;">
          ${t('printers.notFound')}
        </li>
      `;
            return;
        }
        this.printers.forEach(printer => {
            const li = document.createElement('li');
            li.className = `printer-item ${printer.name === this.selectedPrinter ? 'selected' : ''}`;
            li.addEventListener('click', () => this.selectPrinter(printer.name));
            const statusIcon = this.getPrinterStatusIcon(printer.status);
            const typeText = this.getPrinterTypeText(printer.type);
            const defaultText = printer.isDefault ? t('printers.default') : '';
            li.innerHTML = `
        <div class="printer-info">
          <h4>${printer.displayName}${defaultText}</h4>
          <p>${typeText}</p>
        </div>
        <div class="printer-actions">
          <div class="printer-status status-${printer.status}">
            <span>${statusIcon}</span>
            <span>${this.getStatusText(printer.status)}</span>
          </div>
        </div>
      `;
            printerList.appendChild(li);
        });
    }
    selectPrinter(printerName) {
        this.selectedPrinter = printerName;
        this.updatePrintersUI();
        // Сохраняем выбор
        this.saveSettings({ selectedPrinter: printerName });
        this.showNotification(t('printers.selected', { name: printerName }), 'success');
    }
    async testPrinter(printerName) {
        const testBtn = document.querySelector(`[data-printer="${printerName}"]`);
        if (testBtn) {
            testBtn.innerHTML = `<span class="spinner"></span> ${t('printers.testing')}`;
            testBtn.disabled = true;
        }
        try {
            const result = await window.electronAPI.testPrinter(printerName);
            if (result.success) {
                this.showNotification(t('printers.testSuccess'), 'success');
            }
            else {
                this.showNotification(t('printers.testError', { error: String(result.error) }), 'error');
            }
        }
        catch (error) {
            this.showNotification(t('printers.testError', { error: String(error) }), 'error');
        }
        finally {
            if (testBtn) {
                testBtn.innerHTML = `<span>🧪</span> ${t('printers.test')}`;
                testBtn.disabled = false;
            }
        }
    }
    async handleConnect() {
        const restaurantCodeInput = document.getElementById('restaurant-code');
        const agentTokenInput = document.getElementById('agent-token');
        const connectBtn = document.getElementById('connect-btn');
        if (!restaurantCodeInput || !connectBtn || !agentTokenInput)
            return;
        const rawCode = restaurantCodeInput.value.trim().toUpperCase();
        const agentToken = agentTokenInput.value.trim();
        restaurantCodeInput.value = rawCode;
        if (!/^[A-Z0-9]{8}$/.test(rawCode)) {
            this.showNotification(t('connection.invalidCode'), 'error');
            return;
        }
        // 🔑 Проверяем наличие токена
        if (!agentToken || !agentToken.startsWith('agent_')) {
            this.showNotification(t('connection.tokenRequired'), 'error');
            return;
        }
        connectBtn.innerHTML = `<span class="spinner"></span> ${t('connection.connecting')}`;
        connectBtn.disabled = true;
        try {
            // Сохраняем код и токен перед подключением
            await this.saveSettings({
                restaurantCode: rawCode,
                agentToken: agentToken
            });
            const result = await window.electronAPI.connectToRestaurant(rawCode);
            if (result.success) {
                this.showNotification(t('connection.connectingToRestaurant'), 'info');
            }
            else {
                this.showNotification(t('connection.connectError', { error: String(result.message) }), 'error');
            }
        }
        catch (error) {
            this.showNotification(t('connection.connectError', { error: String(error) }), 'error');
        }
        finally {
            connectBtn.innerHTML = `<span>🔗</span> <span data-i18n="connection.connect">${t('connection.connect')}</span>`;
            connectBtn.disabled = false;
        }
    }
    async handleDisconnect() {
        const disconnectBtn = document.getElementById('disconnect-btn');
        if (!disconnectBtn)
            return;
        disconnectBtn.innerHTML = `<span class="spinner"></span> ${t('connection.disconnecting')}`;
        disconnectBtn.disabled = true;
        try {
            await window.electronAPI.disconnect();
            this.showNotification(t('connection.disconnected'), 'info');
        }
        catch (error) {
            this.showNotification(t('connection.disconnectError', { error: String(error) }), 'error');
        }
        finally {
            disconnectBtn.innerHTML = `<span>🚫</span> <span data-i18n="connection.disconnect">${t('connection.disconnect')}</span>`;
            disconnectBtn.disabled = false;
        }
    }
    async handleSaveSettings() {
        const saveBtn = document.getElementById('save-settings-btn');
        if (!saveBtn)
            return;
        const autoLaunch = document.getElementById('auto-launch').checked;
        const minimizeToTray = document.getElementById('minimize-to-tray').checked;
        const notifications = document.getElementById('notifications').checked;
        const settingsToSave = {
            autoLaunch,
            minimizeToTray,
            notifications,
            selectedPrinter: this.selectedPrinter,
            labelOffsetHorizontal: this.horizontalOffset, // 🖨️ Сохраняем сдвиг
            labelOffsetVertical: this.verticalOffset // 🖨️ Сохраняем сдвиг
        };
        saveBtn.innerHTML = `<span class="spinner"></span> ${t('general.saving')}`;
        saveBtn.disabled = true;
        try {
            await this.saveSettings(settingsToSave);
            this.showNotification(t('general.saved'), 'success');
        }
        catch (error) {
            this.showNotification(t('general.saveError', { error: String(error) }), 'error');
        }
        finally {
            saveBtn.innerHTML = `<span>💾</span> <span data-i18n="general.save">${t('general.save')}</span>`;
            saveBtn.disabled = false;
        }
    }
    async handleCheckUpdates() {
        const checkBtn = document.getElementById('check-updates-btn');
        if (!checkBtn)
            return;
        checkBtn.innerHTML = `<span class="spinner"></span> ${t('updates.checkingButton')}`;
        checkBtn.disabled = true;
        // Очищаем предыдущий статус
        this.setUpdateState('checking');
        try {
            await window.electronAPI.checkForUpdates();
            // Не показываем преждевременное сообщение "последняя версия"
            // Ждём события update-available или update-not-available от autoUpdater
        }
        catch (error) {
            this.showNotification(t('updates.checkError', { error: String(error) }), 'error');
            this.setUpdateState('error');
        }
        finally {
            checkBtn.innerHTML = `<span>🔍</span> <span data-i18n="updates.check">${t('updates.check')}</span>`;
            checkBtn.disabled = false;
        }
    }
    handlePrintJob(job) {
        console.log('🖨️ RENDERER: Получена команда печати!', job);
        console.log('🖨️ RENDERER: Job ID:', job.jobId);
        console.log('🖨️ RENDERER: Label Data:', job.labelData);
        // Добавляем этикетку в монитор
        this.addLabelToMonitor(job);
        // Показываем уведомление с правильными полями
        this.showNotification(t('labels.newJob', { product: job.labelData.category }), 'info');
        // Симулируем процесс печати
        this.simulatePrinting(job.jobId);
    }
    async saveSettings(settings) {
        await window.electronAPI.saveSettings(settings);
        // Обновляем локальные настройки
        if (this.settings) {
            this.settings = { ...this.settings, ...settings };
        }
    }
    getPrinterStatusIcon(status) {
        switch (status) {
            case 'ready': return '✅';
            case 'busy': return '🟡';
            case 'error': return '❌';
            case 'offline': return '⚪';
            default: return '❓';
        }
    }
    getPrinterTypeText(type) {
        switch (type) {
            case 'thermal': return t('printers.typeThermal');
            case 'inkjet': return t('printers.typeInkjet');
            case 'laser': return t('printers.typeLaser');
            default: return t('printers.typeUnknown');
        }
    }
    getStatusText(status) {
        switch (status) {
            case 'ready': return t('printers.statusReady');
            case 'busy': return t('printers.statusBusy');
            case 'error': return t('printers.statusError');
            case 'offline': return t('printers.statusOffline');
            default: return t('printers.statusUnknown');
        }
    }
    showNotification(message, type = 'info') {
        const notification = document.createElement('div');
        notification.className = `notification ${type}`;
        notification.textContent = message;
        document.body.appendChild(notification);
        setTimeout(() => {
            if (document.body.contains(notification)) {
                document.body.removeChild(notification);
            }
        }, 5000);
    }
    // 📄 Методы монитора этикеток
    initLabelMonitor() {
        this.updateLabelCountBadge();
        this.updateAutoScrollButton();
    }
    addLabelToMonitor(job) {
        console.log('📄 RENDERER: Добавление этикетки в монитор...', job);
        const labelItem = {
            id: `label_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            labelData: job.labelData,
            status: 'received',
            timestamp: new Date(),
            jobId: job.jobId,
        };
        console.log('📄 RENDERER: Создан labelItem:', labelItem);
        this.printLabels.unshift(labelItem); // Добавляем в начало для показа последних сверху
        console.log('📄 RENDERER: Общее количество этикеток:', this.printLabels.length);
        // Ограничиваем историю 50 этикетками
        if (this.printLabels.length > 50) {
            this.printLabels = this.printLabels.slice(0, 50);
        }
        this.updateLabelMonitorUI();
        this.updateLabelCountBadge();
        console.log('📄 RENDERER: UI обновлен!');
    }
    updateLabelStatus(jobId, status, errorMessage) {
        const labelIndex = this.printLabels.findIndex(label => label.jobId === jobId);
        if (labelIndex !== -1 && this.printLabels[labelIndex]) {
            this.printLabels[labelIndex].status = status;
            if (errorMessage && this.printLabels[labelIndex]) {
                this.printLabels[labelIndex].errorMessage = errorMessage;
            }
            this.updateLabelMonitorUI();
        }
    }
    updateLabelMonitorUI() {
        const monitor = document.getElementById('label-monitor');
        const noLabelsMessage = document.getElementById('no-labels-message');
        if (!monitor || !noLabelsMessage)
            return;
        if (this.printLabels.length === 0) {
            noLabelsMessage.style.display = 'block';
            return;
        }
        noLabelsMessage.style.display = 'none';
        // Очищаем старые элементы, кроме сообщения "нет этикеток"
        const existingLabels = monitor.querySelectorAll('.label-item');
        existingLabels.forEach(item => item.remove());
        // Добавляем новые элементы этикеток
        this.printLabels.forEach(label => {
            const labelElement = this.createLabelElement(label);
            monitor.appendChild(labelElement);
        });
        // Автоскролл к последней этикетке
        if (this.autoScroll && this.printLabels.length > 0) {
            const firstLabel = monitor.querySelector('.label-item');
            if (firstLabel) {
                firstLabel.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    }
    createLabelElement(label) {
        const div = document.createElement('div');
        div.className = `label-item ${label.status}`;
        div.id = `label-${label.id}`;
        const statusIcon = this.getLabelStatusIcon(label.status);
        const statusText = this.getLabelStatusText(label.status);
        const timeString = label.timestamp.toLocaleTimeString(i18n.locale, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        // Используем правильные поля из обновленного интерфейса
        const productName = label.labelData.category || t('labels.unknownProduct');
        const chefName = label.labelData.preparerName || t('labels.unknownChef');
        // Форматируем дату срока годности
        let expiryDateText = t('labels.notSpecified');
        if (label.labelData.expiryDate) {
            try {
                const expiryDate = new Date(label.labelData.expiryDate);
                expiryDateText = expiryDate.toLocaleDateString(i18n.locale);
            }
            catch (error) {
                expiryDateText = label.labelData.expiryDate;
            }
        }
        div.innerHTML = `
      <div class="label-header">
        <div class="label-info">
          <div class="label-name">${productName}</div>
          <div class="label-details">
            <span>👨‍🍳 ${chefName}</span>
            <span>${t('labels.expiresBy', { date: expiryDateText })}</span>
            ${label.labelData.temperature ? `<span>🌡️ ${label.labelData.temperature}</span>` : ''}
            ${label.labelData.labelId ? `<span>🏷️ ${label.labelData.labelId}</span>` : ''}
          </div>
          <div class="label-job-id">ID: ${label.jobId}</div>
        </div>
        <div>
          <div class="label-status ${label.status}">
            <span>${statusIcon}</span>
            <span>${statusText}</span>
          </div>
          <div class="label-timestamp">${timeString}</div>
        </div>
      </div>
      ${label.errorMessage ? `<div style="color: #f56565; font-size: 12px; margin-top: 8px;">❌ ${label.errorMessage}</div>` : ''}
    `;
        return div;
    }
    getLabelStatusIcon(status) {
        switch (status) {
            case 'received': return '📨';
            case 'printing': return '🖨️';
            case 'completed': return '✅';
            case 'error': return '❌';
            default: return '❓';
        }
    }
    getLabelStatusText(status) {
        switch (status) {
            case 'received': return t('labels.statusReceived');
            case 'printing': return t('labels.statusPrinting');
            case 'completed': return t('labels.statusCompleted');
            case 'error': return t('labels.statusError');
            default: return t('labels.statusUnknown');
        }
    }
    updateLabelCountBadge() {
        const badge = document.getElementById('label-count-badge');
        if (badge) {
            badge.textContent = this.printLabels.length.toString();
        }
    }
    toggleAutoScroll() {
        this.autoScroll = !this.autoScroll;
        this.updateAutoScrollButton();
    }
    updateAutoScrollButton() {
        const btn = document.getElementById('auto-scroll-btn');
        const text = document.getElementById('auto-scroll-text');
        if (btn && text) {
            if (this.autoScroll) {
                text.textContent = t('labels.autoScrollOn');
                btn.className = 'btn btn-primary';
            }
            else {
                text.textContent = t('labels.autoScrollOff');
                btn.className = 'btn btn-secondary';
            }
        }
    }
    clearLabelHistory() {
        if (this.printLabels.length === 0) {
            this.showNotification(t('labels.historyEmpty'), 'info');
            return;
        }
        if (confirm(t('labels.confirmClear', { count: this.printLabels.length }))) {
            this.printLabels = [];
            this.updateLabelMonitorUI();
            this.updateLabelCountBadge();
            this.showNotification(t('labels.historyCleared'), 'success');
        }
    }
    simulatePrinting(jobId) {
        // Симулируем процесс печати для демонстрации
        setTimeout(() => {
            this.updateLabelStatus(jobId, 'printing');
        }, 500);
        setTimeout(() => {
            // Симулируем успешную или ошибочную печать
            const success = Math.random() > 0.1; // 90% успеха
            if (success) {
                this.updateLabelStatus(jobId, 'completed');
            }
            else {
                this.updateLabelStatus(jobId, 'error', t('labels.printerUnavailable'));
            }
        }, 2000 + Math.random() * 3000); // 2-5 секунд
    }
    // 🖨️ Методы настройки сдвига печати
    adjustOffset(type, delta) {
        if (type === 'horizontal') {
            this.horizontalOffset = Math.round((this.horizontalOffset + delta) * 10) / 10;
        }
        else {
            this.verticalOffset = Math.round((this.verticalOffset + delta) * 10) / 10;
        }
        this.updateOffsetInputs();
    }
    updateOffsetInputs() {
        // Обновляем input значения
        const horizontalInput = document.getElementById('horizontal-offset-input');
        if (horizontalInput) {
            horizontalInput.value = this.horizontalOffset.toFixed(1);
        }
        const verticalInput = document.getElementById('vertical-offset-input');
        if (verticalInput) {
            verticalInput.value = this.verticalOffset.toFixed(1);
        }
        // Обновляем подсказки (hints)
        const horizontalHint = document.getElementById('horizontal-offset-hint');
        if (horizontalHint) {
            if (this.horizontalOffset > 0) {
                horizontalHint.textContent = t('general.offsetRight');
            }
            else if (this.horizontalOffset < 0) {
                horizontalHint.textContent = t('general.offsetLeft');
            }
            else {
                horizontalHint.textContent = t('general.offsetCenter');
            }
        }
        const verticalHint = document.getElementById('vertical-offset-hint');
        if (verticalHint) {
            if (this.verticalOffset > 0) {
                verticalHint.textContent = t('general.offsetUp');
            }
            else if (this.verticalOffset < 0) {
                verticalHint.textContent = t('general.offsetDown');
            }
            else {
                verticalHint.textContent = t('general.offsetCenter');
            }
        }
    }
}
// Запуск приложения после загрузки DOM
document.addEventListener('DOMContentLoaded', () => {
    new PrintAgentApp();
});
export {};
//# sourceMappingURL=index.js.map