// ==================== ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ ====================
let currentUser = null;
let quillEditor = null;
let uploadedFiles = [];
let ws = null;
let documentsCache = [];
let editingDocumentId = null;
const charts = {};
const API_BASE = `${window.location.origin}/api`;

// ==================== ИНИЦИАЛИЗАЦИЯ ====================
document.addEventListener('DOMContentLoaded', async function() {
    const token = localStorage.getItem('haccp_token');
    if (!token) {
        window.location.href = 'login.html';
        return;
    }

    await loadUserData();
    initQuillEditor();
    initCharts();
    initWebSocket();
    setupEventListeners();
    await loadDashboardData();
    navigateTo('dashboard');
});

function authHeaders() {
    return {
        'Authorization': `Bearer ${localStorage.getItem('haccp_token')}`
    };
}

// ==================== АВТОРИЗАЦИЯ ====================
async function loadUserData() {
    try {
        const response = await fetch(`${API_BASE}/auth/me`, {
            headers: authHeaders()
        });

        if (!response.ok) {
            throw new Error('Ошибка авторизации');
        }

        currentUser = await response.json();

        document.getElementById('username').textContent = currentUser.username;
        document.getElementById('userRole').textContent = getRoleName(currentUser.role);
        document.getElementById('userAvatar').textContent = currentUser.username.charAt(0).toUpperCase();

        const settingsUsername = document.getElementById('settingsUsername');
        if (settingsUsername) settingsUsername.value = currentUser.username || '';
        const settingsEmail = document.getElementById('settingsEmail');
        if (settingsEmail) settingsEmail.value = currentUser.email || '';
        const settingsOrg = document.getElementById('settingsOrg');
        if (settingsOrg) settingsOrg.value = currentUser.organization || '';
        const settingsRole = document.getElementById('settingsRole');
        if (settingsRole) settingsRole.value = getRoleName(currentUser.role);

        updateUIByRole();
    } catch (error) {
        console.error('Ошибка загрузки данных пользователя:', error);
        showToast('Ошибка авторизации', 'error');
        localStorage.removeItem('haccp_token');
        window.location.href = 'login.html';
    }
}

function getRoleName(role) {
    const roles = {
        admin: 'Администратор',
        manager: 'Менеджер',
        employee: 'Сотрудник'
    };
    return roles[role] || role;
}

function updateUIByRole() {
    if (!currentUser) return;
    if (currentUser.role === 'employee') {
        // Можно ограничить доступ к некоторым функциям
    }
}

// ==================== ВЫХОД ====================
function logout() {
    if (confirm('Вы действительно хотите выйти?')) {
        localStorage.removeItem('haccp_token');
        localStorage.removeItem('haccp_user');

        if (ws) {
            ws.close();
        }

        showToast('Вы успешно вышли', 'success');
        setTimeout(() => {
            window.location.href = 'login.html';
        }, 800);
    }
}

// ==================== НАВИГАЦИЯ ====================
function toggleSidebar() {
    document.querySelector('.sidebar')?.classList.toggle('active');
}

function navigateTo(page) {
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));

    const target = document.getElementById(page);
    if (target) {
        target.classList.add('active');
    }

    const titleEl = document.getElementById('pageTitle');
    if (titleEl) {
        titleEl.textContent = getPageTitle(page);
    }

    document.querySelectorAll('.nav-item').forEach((item) => item.classList.remove('active'));
    const active = document.querySelector(`[data-page="${page}"]`);
    if (active) {
        active.classList.add('active');
    }

    loadPageData(page);
}

function getPageTitle(page) {
    const titles = {
        dashboard: 'Дашборд',
        documents: 'Документы',
        editor: 'Редактор',
        upload: 'Загрузка файлов',
        reports: 'Отчеты',
        settings: 'Настройки'
    };
    return titles[page] || page;
}

function loadPageData(page) {
    switch (page) {
        case 'dashboard':
            loadDashboardData();
            break;
        case 'documents':
            loadDocuments();
            break;
        case 'reports':
            loadReportsData();
            break;
        default:
            break;
    }
}

// ==================== РЕДАКТОР QUILL ====================
function initQuillEditor() {
    const container = document.getElementById('quillEditor');
    if (!container || typeof Quill === 'undefined') {
        return;
    }

    quillEditor = new Quill('#quillEditor', {
        theme: 'snow',
        modules: {
            toolbar: [
                [{ header: [1, 2, 3, 4, 5, 6, false] }],
                ['bold', 'italic', 'underline', 'strike'],
                [{ list: 'ordered' }, { list: 'bullet' }],
                [{ align: [] }],
                [{ color: [] }, { background: [] }],
                ['link', 'image', 'code-block'],
                ['clean']
            ]
        }
    });
}

// ==================== ДАШБОРД ====================
async function loadDashboardData() {
    await Promise.all([loadDashboardStats(), loadDocuments(), loadNotifications()]);
    renderActivityList();
}

async function loadDashboardStats() {
    try {
        const response = await fetch(`${API_BASE}/dashboard/stats`, { headers: authHeaders() });
        if (!response.ok) {
            throw new Error('Ошибка загрузки статистики');
        }
        const stats = await response.json();
        setText('totalDocs', stats.totalDocs);
        setText('compliance', `${stats.compliance}%`);
        setText('criticalPoints', stats.criticalPoints);
        setText('improvement', stats.improvement || '+0%');
    } catch (error) {
        console.error('Ошибка загрузки статистики:', error);
    }
}

// ==================== ДОКУМЕНТЫ ====================
async function loadDocuments(type = '', status = '', search = '') {
    try {
        const params = new URLSearchParams({
            type,
            status,
            search,
            page: 1,
            limit: 200
        });

        const response = await fetch(`${API_BASE}/documents?${params}`, {
            headers: authHeaders()
        });

        if (!response.ok) {
            throw new Error('Ошибка загрузки документов');
        }

        const data = await response.json();
        documentsCache = data.documents || [];

        renderDocuments(documentsCache);
        updateDocumentCounters(documentsCache);
        updateChartsFromDocuments(documentsCache);
        renderActivityList();
    } catch (error) {
        console.error('Ошибка загрузки документов:', error);
        showToast('Ошибка загрузки документов', 'error');
    }
}
function renderDocuments(documents) {
    const container = document.getElementById('documentsGrid');
    if (!container) return;

    container.innerHTML = '';

    if (!documents.length) {
        container.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 60px;">
                <i class="fas fa-file-alt" style="font-size: 64px; color: #cbd5e1; margin-bottom: 20px;"></i>
                <p style="color: #64748b; font-size: 18px;">Нет документов</p>
            </div>
        `;
        return;
    }

    documents.forEach((doc) => {
        const card = document.createElement('div');
        card.className = 'doc-card';
        card.innerHTML = `
            <div class="doc-card-header">
                <div>
                    <div class="doc-title">${escapeHtml(doc.title)}</div>
                    <div class="doc-meta">
                        <span>${doc.type}</span>
                        <span>${new Date(doc.createdAt).toLocaleDateString('ru-RU')}</span>
                    </div>
                </div>
                <span class="doc-status status-${doc.status.replace(/\s+/g, '-')}">${doc.status}</span>
            </div>
            <div class="doc-actions">
                <button class="doc-btn btn-view" onclick="viewDocument('${doc._id}')">
                    <i class="fas fa-eye"></i> Просмотр
                </button>
                <button class="doc-btn btn-edit" onclick="editDocument('${doc._id}')">
                    <i class="fas fa-edit"></i> Редактировать
                </button>
                ${currentUser && currentUser.role === 'admin' ? `
                <button class="doc-btn btn-delete" onclick="deleteDocument('${doc._id}')">
                    <i class="fas fa-trash"></i> Удалить
                </button>
                ` : ''}
            </div>
        `;
        container.appendChild(card);
    });
}

function updateDocumentCounters(documents) {
    const total = documents.length;
    setText('docsCount', total);
    setText('totalDocs', total);

    const compliant = documents.filter((doc) => ['Готов', 'Одобрен'].includes(doc.status)).length;
    const compliance = total ? Math.round((compliant / total) * 100) : 0;
    setText('compliance', `${compliance}%`);

    const criticalPoints = documents.reduce(
        (sum, doc) => sum + ((doc.criticalPoints || []).length),
        0
    );
    setText('criticalPoints', criticalPoints);
}

function renderActivityList() {
    const container = document.getElementById('activityList');
    if (!container) return;

    const recentDocs = [...documentsCache]
        .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
        .slice(0, 5);

    if (!recentDocs.length) {
        container.innerHTML = '<p style="color:#64748b;">Нет активности</p>';
        return;
    }

    container.innerHTML = recentDocs
        .map((doc) => `
            <div class="activity-item">
                <div>
                    <div class="activity-title">${escapeHtml(doc.title)}</div>
                    <div class="activity-meta">${doc.status}</div>
                </div>
                <div class="activity-meta">${new Date(doc.updatedAt).toLocaleDateString('ru-RU')}</div>
            </div>
        `)
        .join('');
}

// ==================== СОЗДАНИЕ ДОКУМЕНТА ====================
function openCreateModal() {
    document.getElementById('createModal')?.classList.add('active');
}

function closeModal(modalId) {
    document.getElementById(modalId)?.classList.remove('active');
}

function createNewDocument(type) {
    closeModal('createModal');

    switch (type) {
        case 'editor':
            navigateTo('editor');
            break;
        case 'upload':
            navigateTo('upload');
            break;
        case 'template':
            showToast('Функция шаблонов в разработке', 'info');
            break;
        default:
            break;
    }
}

async function saveDocument() {
    try {
        const title = document.getElementById('docTitle').value.trim();
        const type = document.getElementById('docType').value;
        const status = document.getElementById('docStatus').value;
        const content = quillEditor ? quillEditor.root.innerHTML : '';
        const tags = document.getElementById('docTags').value
            .split(',')
            .map((t) => t.trim())
            .filter((t) => t);

        if (!title) {
            showToast('Введите название документа', 'error');
            return;
        }

        const formData = new FormData();
        formData.append('title', title);
        formData.append('type', type);
        formData.append('content', content);
        formData.append('status', status);
        formData.append('tags', JSON.stringify(tags));

        const isEdit = Boolean(editingDocumentId);
        const endpoint = isEdit ? `${API_BASE}/documents/${editingDocumentId}` : `${API_BASE}/documents`;

        const response = await fetch(endpoint, {
            method: isEdit ? 'PUT' : 'POST',
            headers: authHeaders(),
            body: formData
        });

        if (!response.ok) {
            throw new Error('Ошибка сохранения документа');
        }

        showToast(isEdit ? 'Документ обновлен' : 'Документ создан', 'success');
        editingDocumentId = null;

        if (quillEditor) {
            quillEditor.root.innerHTML = '';
        }
        document.getElementById('docTitle').value = '';
        document.getElementById('docTags').value = '';
        document.getElementById('docStatus').value = 'Черновик';

        await loadDocuments();
        navigateTo('documents');
    } catch (error) {
        console.error('Ошибка сохранения документа:', error);
        showToast('Ошибка сохранения документа', 'error');
    }
}

function saveDraft() {
    const title = document.getElementById('docTitle').value;
    const content = quillEditor ? quillEditor.root.innerHTML : '';

    localStorage.setItem(
        'haccp_draft',
        JSON.stringify({
            title,
            content,
            timestamp: new Date().toISOString()
        })
    );

    showToast('Черновик сохранен', 'success');
}

async function viewDocument(id) {
    const doc = documentsCache.find((item) => item._id === id);
    if (doc && doc.fileUrl) {
        window.open(doc.fileUrl, '_blank');
    } else {
        showToast('Файл не прикреплен', 'info');
    }
}

async function editDocument(id) {
    try {
        const response = await fetch(`${API_BASE}/documents/${id}`, { headers: authHeaders() });
        if (!response.ok) {
            throw new Error('Ошибка получения документа');
        }
        const doc = await response.json();

        editingDocumentId = doc._id;
        document.getElementById('docTitle').value = doc.title || '';
        document.getElementById('docType').value = doc.type || 'Журналы контроля';
        document.getElementById('docStatus').value = doc.status || 'Черновик';
        document.getElementById('docTags').value = (doc.tags || []).join(', ');
        if (quillEditor) {
            quillEditor.root.innerHTML = doc.content || '';
        }

        navigateTo('editor');
    } catch (error) {
        console.error('Ошибка загрузки документа:', error);
        showToast('Ошибка загрузки документа', 'error');
    }
}

async function deleteDocument(id) {
    if (!confirm('Удалить документ?')) {
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/documents/${id}`, {
            method: 'DELETE',
            headers: authHeaders()
        });

        if (!response.ok) {
            throw new Error('Ошибка удаления');
        }

        showToast('Документ удален', 'success');
        await loadDocuments();
    } catch (error) {
        console.error('Ошибка удаления:', error);
        showToast('Ошибка удаления документа', 'error');
    }
}
// ==================== ЗАГРУЗКА ФАЙЛОВ ====================
function setupEventListeners() {
    document.querySelectorAll('.nav-item').forEach((item) => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const page = item.getAttribute('data-page');
            navigateTo(page);
        });
    });

    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            loadDocuments('', '', e.target.value);
        });
    }

    const typeFilter = document.getElementById('typeFilter');
    const statusFilter = document.getElementById('statusFilter');
    if (typeFilter) {
        typeFilter.addEventListener('change', (e) => {
            loadDocuments(e.target.value, statusFilter ? statusFilter.value : '');
        });
    }
    if (statusFilter) {
        statusFilter.addEventListener('change', (e) => {
            loadDocuments(typeFilter ? typeFilter.value : '', e.target.value);
        });
    }

    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');

    if (dropZone && fileInput) {
        dropZone.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', handleFileSelect);

        ['dragover', 'dragenter'].forEach((event) => {
            dropZone.addEventListener(event, (e) => {
                e.preventDefault();
                dropZone.classList.add('drag-over');
            });
        });

        ['dragleave', 'drop'].forEach((event) => {
            dropZone.addEventListener(event, () => {
                dropZone.classList.remove('drag-over');
            });
        });

        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            handleFileSelect(e);
        });
    }
}

function handleFileSelect(e) {
    const files = e.target.files || e.dataTransfer.files;
    uploadedFiles = Array.from(files);
    renderUploadList();
}

function renderUploadList() {
    const container = document.getElementById('uploadList');
    if (!container) return;

    container.innerHTML = '';

    uploadedFiles.forEach((file, index) => {
        const item = document.createElement('div');
        item.className = 'upload-item';
        item.innerHTML = `
            <div class="upload-item-name">${escapeHtml(file.name)}</div>
            <div class="upload-item-meta">
                <span class="upload-item-size">${(file.size / 1024 / 1024).toFixed(2)}</span>
                <span class="upload-item-status status-uploading" id="status-${index}">Ожидание</span>
            </div>
            <div class="upload-item-progress">
                <div class="upload-item-progress-bar" id="progress-${index}"></div>
            </div>
        `;
        container.appendChild(item);
    });
}

async function uploadFiles() {
    if (uploadedFiles.length === 0) {
        showToast('Выберите файлы для загрузки', 'error');
        return;
    }

    const formData = new FormData();
    uploadedFiles.forEach((file) => formData.append('files', file));

    try {
        const response = await fetch(`${API_BASE}/uploads`, {
            method: 'POST',
            headers: authHeaders(),
            body: formData
        });

        if (!response.ok) {
            throw new Error('Ошибка загрузки');
        }

        await response.json();
        uploadedFiles.forEach((_, index) => {
            const status = document.getElementById(`status-${index}`);
            const bar = document.getElementById(`progress-${index}`);
            if (bar) bar.style.width = '100%';
            if (status) {
                status.textContent = 'Готово';
                status.className = 'upload-item-status status-success';
            }
        });

        showToast('Файлы успешно загружены', 'success');
        uploadedFiles = [];
    } catch (error) {
        console.error('Ошибка загрузки файлов:', error);
        showToast('Ошибка загрузки файлов', 'error');
    }
}
// ==================== УВЕДОМЛЕНИЯ ====================
function toggleNotifications() {
    const modal = document.getElementById('notificationsModal');
    if (!modal) return;
    modal.classList.toggle('active');

    if (modal.classList.contains('active')) {
        loadNotifications();
    }
}

async function loadNotifications() {
    try {
        const response = await fetch(`${API_BASE}/notifications?limit=20`, {
            headers: authHeaders()
        });

        if (!response.ok) {
            throw new Error('Ошибка загрузки уведомлений');
        }

        const data = await response.json();
        renderNotifications(data.notifications || []);
        setText('notificationBadge', data.unreadCount || 0);
    } catch (error) {
        console.error('Ошибка загрузки уведомлений:', error);
    }
}

function renderNotifications(notifications) {
    const container = document.getElementById('notificationsList');
    if (!container) return;

    container.innerHTML = '';

    if (notifications.length === 0) {
        container.innerHTML = '<p style="text-align: center; padding: 40px; color: #64748b;">Нет уведомлений</p>';
        return;
    }

    notifications.forEach((notification) => {
        const item = document.createElement('div');
        item.className = `notification-item ${notification.read ? '' : 'unread'}`;
        item.innerHTML = `
            <div class="notification-item-content">
                <div class="notification-icon icon-${getNotificationIcon(notification.type)}">
                    <i class="fas ${getNotificationIconClass(notification.type)}"></i>
                </div>
                <div class="notification-text">
                    <div class="notification-title">${getNotificationTitle(notification.type)}</div>
                    <div class="notification-message">${escapeHtml(notification.message)}</div>
                    <div class="notification-time">${timeAgo(notification.createdAt)}</div>
                </div>
            </div>
        `;
        item.addEventListener('click', () => {
            if (notification.link) {
                window.location.href = notification.link;
            }
            markNotificationAsRead(notification._id);
        });
        container.appendChild(item);
    });
}

function getNotificationIcon(type) {
    const icons = {
        document_assigned: 'document',
        document_updated: 'document',
        comment: 'comment',
        status_change: 'status'
    };
    return icons[type] || 'document';
}

function getNotificationIconClass(type) {
    const classes = {
        document_assigned: 'fa-file-alt',
        document_updated: 'fa-file-alt',
        comment: 'fa-comment',
        status_change: 'fa-exchange-alt'
    };
    return classes[type] || 'fa-bell';
}

function getNotificationTitle(type) {
    const titles = {
        document_assigned: 'Новый документ',
        document_updated: 'Документ обновлен',
        comment: 'Новый комментарий',
        status_change: 'Изменение статуса'
    };
    return titles[type] || 'Уведомление';
}

function timeAgo(dateString) {
    const date = new Date(dateString);
    const now = new Date();
    const diff = now - date;

    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days} дн. назад`;
    if (hours > 0) return `${hours} ч. назад`;
    if (minutes > 0) return `${minutes} мин. назад`;
    return 'только что';
}

async function markNotificationAsRead(id) {
    try {
        await fetch(`${API_BASE}/notifications/${id}/read`, {
            method: 'PUT',
            headers: authHeaders()
        });
        loadNotifications();
    } catch (error) {
        console.error('Ошибка обновления уведомления:', error);
    }
}

async function markAllAsRead() {
    try {
        await fetch(`${API_BASE}/notifications/read-all`, {
            method: 'PUT',
            headers: authHeaders()
        });
        showToast('Все уведомления отмечены как прочитанные', 'success');
        loadNotifications();
    } catch (error) {
        console.error('Ошибка обновления уведомлений:', error);
    }
}

// ==================== WEBSOCKET ====================
function initWebSocket() {
    try {
        const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
        ws = new WebSocket(`${protocol}://${window.location.host}`);

        ws.onopen = () => {
            ws.send(
                JSON.stringify({
                    type: 'subscribe',
                    userId: currentUser?._id
                })
            );
        };

        ws.onmessage = (event) => {
            const data = JSON.parse(event.data);
            if (data.type === 'notification') {
                showToast(data.data.message, 'info');
                loadNotifications();
            }
        };

        ws.onerror = (error) => {
            console.error('WebSocket ошибка:', error);
        };

        ws.onclose = () => {
            setTimeout(initWebSocket, 5000);
        };
    } catch (error) {
        console.error('Ошибка инициализации WebSocket:', error);
    }
}
// ==================== ГРАФИКИ ====================
function initCharts() {
    if (typeof Chart === 'undefined') {
        return;
    }

    const docsCanvas = document.getElementById('docsChart');
    if (docsCanvas) {
        charts.docsChart = new Chart(docsCanvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels: [],
                datasets: [{
                    label: 'Документы',
                    data: [],
                    backgroundColor: 'rgba(59, 130, 246, 0.5)',
                    borderColor: 'rgba(59, 130, 246, 1)',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } }
            }
        });
    }

    const statusCanvas = document.getElementById('statusChart');
    if (statusCanvas) {
        charts.statusChart = new Chart(statusCanvas.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: [],
                datasets: [{
                    data: [],
                    backgroundColor: ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#94a3b8']
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom' } }
            }
        });
    }

    const typeCanvas = document.getElementById('typeChart');
    if (typeCanvas) {
        charts.typeChart = new Chart(typeCanvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels: [],
                datasets: [{
                    label: 'Типы',
                    data: [],
                    backgroundColor: 'rgba(16, 185, 129, 0.5)'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } }
            }
        });
    }

    const timelineCanvas = document.getElementById('timelineChart');
    if (timelineCanvas) {
        charts.timelineChart = new Chart(timelineCanvas.getContext('2d'), {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: 'Документы',
                    data: [],
                    borderColor: '#3b82f6',
                    backgroundColor: 'rgba(59, 130, 246, 0.1)',
                    fill: true,
                    tension: 0.4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } }
            }
        });
    }

    const statusPieCanvas = document.getElementById('statusPieChart');
    if (statusPieCanvas) {
        charts.statusPieChart = new Chart(statusPieCanvas.getContext('2d'), {
            type: 'pie',
            data: {
                labels: [],
                datasets: [{
                    data: [],
                    backgroundColor: ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#94a3b8']
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false
            }
        });
    }

    const activityCanvas = document.getElementById('activityChart');
    if (activityCanvas) {
        charts.activityChart = new Chart(activityCanvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels: [],
                datasets: [{
                    label: 'Документы',
                    data: [],
                    backgroundColor: 'rgba(245, 158, 11, 0.5)'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } }
            }
        });
    }
}

function updateChartsFromDocuments(documents) {
    if (!documents || !documents.length) {
        return;
    }

    const statusMap = {};
    const typeMap = {};
    const activityMap = {};

    documents.forEach((doc) => {
        statusMap[doc.status] = (statusMap[doc.status] || 0) + 1;
        typeMap[doc.type] = (typeMap[doc.type] || 0) + 1;
        const author = doc.createdBy?.username || 'Без автора';
        activityMap[author] = (activityMap[author] || 0) + 1;
    });

    const monthLabels = [];
    const monthKeys = [];
    const monthCounts = [];
    const now = new Date();

    for (let i = 5; i >= 0; i--) {
        const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const label = date.toLocaleString('ru-RU', { month: 'short' });
        monthLabels.push(label);
        monthKeys.push(`${date.getFullYear()}-${date.getMonth()}`);
        monthCounts.push(0);
    }

    documents.forEach((doc) => {
        const date = new Date(doc.createdAt);
        const key = `${date.getFullYear()}-${date.getMonth()}`;
        const index = monthKeys.indexOf(key);
        if (index >= 0) {
            monthCounts[index] += 1;
        }
    });

    if (charts.docsChart) {
        charts.docsChart.data.labels = monthLabels;
        charts.docsChart.data.datasets[0].data = monthCounts;
        charts.docsChart.update();
    }

    const statusLabels = Object.keys(statusMap);
    const statusValues = Object.values(statusMap);

    if (charts.statusChart) {
        charts.statusChart.data.labels = statusLabels;
        charts.statusChart.data.datasets[0].data = statusValues;
        charts.statusChart.update();
    }

    if (charts.statusPieChart) {
        charts.statusPieChart.data.labels = statusLabels;
        charts.statusPieChart.data.datasets[0].data = statusValues;
        charts.statusPieChart.update();
    }

    if (charts.typeChart) {
        charts.typeChart.data.labels = Object.keys(typeMap);
        charts.typeChart.data.datasets[0].data = Object.values(typeMap);
        charts.typeChart.update();
    }

    if (charts.timelineChart) {
        charts.timelineChart.data.labels = monthLabels;
        charts.timelineChart.data.datasets[0].data = monthCounts;
        charts.timelineChart.update();
    }

    if (charts.activityChart) {
        charts.activityChart.data.labels = Object.keys(activityMap);
        charts.activityChart.data.datasets[0].data = Object.values(activityMap);
        charts.activityChart.update();
    }
}

// ==================== ОТЧЕТЫ ====================
function loadReportsData() {
    updateChartsFromDocuments(documentsCache);
}

async function exportToPDF() {
    try {
        const response = await fetch(`${API_BASE}/reports/summary/pdf`, {
            headers: authHeaders()
        });

        if (!response.ok) {
            throw new Error('Ошибка экспорта');
        }

        const blob = await response.blob();
        downloadBlob(blob, 'haccp-summary.pdf');
    } catch (error) {
        console.error('Ошибка экспорта в PDF:', error);
        showToast('Ошибка экспорта в PDF', 'error');
    }
}

async function exportToExcel() {
    try {
        const response = await fetch(`${API_BASE}/documents/export/excel`, {
            headers: authHeaders()
        });

        if (!response.ok) {
            throw new Error('Ошибка экспорта');
        }

        const blob = await response.blob();
        downloadBlob(blob, 'haccp-documents.csv');
    } catch (error) {
        console.error('Ошибка экспорта в Excel:', error);
        showToast('Ошибка экспорта в Excel', 'error');
    }
}

function exportToWord() {
    if (!documentsCache.length) {
        showToast('Нет данных для экспорта', 'info');
        return;
    }

    const rows = documentsCache
        .map(
            (doc) => `<tr><td>${escapeHtml(doc.title)}</td><td>${doc.type}</td><td>${doc.status}</td><td>${new Date(doc.createdAt).toLocaleDateString('ru-RU')}</td></tr>`
        )
        .join('');

    const html = `
        <html>
        <head><meta charset="utf-8"></head>
        <body>
            <h2>HACCP документы</h2>
            <table border="1" cellpadding="6" cellspacing="0">
                <tr><th>Название</th><th>Тип</th><th>Статус</th><th>Дата</th></tr>
                ${rows}
            </table>
        </body>
        </html>
    `;

    const blob = new Blob([html], { type: 'application/msword' });
    downloadBlob(blob, 'haccp-documents.doc');
}

// ==================== НАСТРОЙКИ ====================
async function changePassword() {
    const currentPassword = document.getElementById('currentPassword')?.value || '';
    const newPassword = document.getElementById('newPassword')?.value || '';
    const confirmPassword = document.getElementById('confirmPassword')?.value || '';

    if (!currentPassword || !newPassword || !confirmPassword) {
        showToast('Заполните все поля', 'error');
        return;
    }
    if (newPassword !== confirmPassword) {
        showToast('Пароли не совпадают', 'error');
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/auth/password`, {
            method: 'PUT',
            headers: {
                ...authHeaders(),
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ currentPassword, newPassword })
        });

        if (!response.ok) {
            throw new Error('Ошибка обновления');
        }

        showToast('Пароль обновлен', 'success');
        document.getElementById('currentPassword').value = '';
        document.getElementById('newPassword').value = '';
        document.getElementById('confirmPassword').value = '';
    } catch (error) {
        console.error('Ошибка смены пароля:', error);
        showToast('Ошибка смены пароля', 'error');
    }
}

// ==================== УТИЛИТЫ ====================
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    if (!toast) return;

    toast.className = `toast ${type} active`;
    toast.innerHTML = `
        <i class="fas ${type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-times-circle' : 'fa-info-circle'}"></i>
        <span>${message}</span>
    `;

    setTimeout(() => {
        toast.classList.remove('active');
    }, 3000);
}

function setText(id, value) {
    const el = document.getElementById(id);
    if (el) {
        el.textContent = value;
    }
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}
