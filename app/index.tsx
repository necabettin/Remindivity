import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Alert,
    FlatList,
    LogBox,
    Modal,
    Platform,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import './i18n';

LogBox.ignoreLogs(['expo-notifications: Android Push notifications']);

Notifications.setNotificationHandler({
    handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
    }),
});

const STORAGE_KEY = '@payments_app_data';

// Color Palette
const COLORS = {
    background: '#121212',
    surface: '#1e1e1e',
    primary: '#bb86fc',
    secondary: '#03dac6',
    textPrimary: '#ffffff',
    textSecondary: '#b3b3b3',
    borderColor: 'rgba(255,255,255,0.1)',

    unpaidBg: 'transparent',
    unpaidText: '#ff5252', // Red
    unpaidBorder: 'transparent',

    paidBg: 'transparent',
    paidText: '#4caf50', // Green
    paidBorder: 'transparent'
};

const defaultData = {
    payments: [],
    history: [], // [{ month: "2026-04", paidStatus: {...}, paymentsSnapshot: [...] }]
    lastOpenedMonth: "",
    settings: {
        pushEnabled: true,
        reminderDays: 1,
        reminderTime: "12:00",
        language: ""
    }
};

export default function App() {
    const { t, i18n } = useTranslation();
    const [appData, setAppData] = useState(defaultData);
    const [isModalVisible, setModalVisible] = useState(false);
    const [isHistoryModalVisible, setHistoryModalVisible] = useState(false);
    const [isSettingsModalVisible, setSettingsModalVisible] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);
    const [selectedHistoryMonth, setSelectedHistoryMonth] = useState(null);
    const [editingId, setEditingId] = useState(null);

    // Form State
    const [formMiktar, setFormMiktar] = useState('');
    const [formKim, setFormKim] = useState('');
    const [formTip, setFormTip] = useState('');
    const [formTarih, setFormTarih] = useState('');
    const [formNot, setFormNot] = useState('');

    useEffect(() => {
        loadData();
        setupNotifications();
        requestNotificationPermissions();
    }, []);

    const setupNotifications = async () => {
        if (Platform.OS === 'android') {
            await Notifications.setNotificationChannelAsync('default', {
                name: 'default',
                importance: Notifications.AndroidImportance.MAX,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#FF231F7C',
            });
        }
    };

    const requestNotificationPermissions = async () => {
        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;
        if (existingStatus !== 'granted') {
            const { status } = await Notifications.requestPermissionsAsync();
            finalStatus = status;
        }
        return finalStatus === 'granted';
    };

    const getCurrentMonthStr = () => {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        return `${y}-${m}`;
    };

    const loadData = async () => {
        try {
            const storedDataStr = await AsyncStorage.getItem(STORAGE_KEY);
            let data = defaultData;
            if (storedDataStr) {
                const parsed = JSON.parse(storedDataStr);
                // Ensure new fields exist for legacy users
                data = { ...defaultData, ...parsed, settings: { ...defaultData.settings, ...(parsed.settings || {}) } };
            }

            if (data.settings.language) {
                i18n.changeLanguage(data.settings.language);
            }

            const currentMonth = getCurrentMonthStr();

            // Automatic Reset Logic (1st day of the month check)
            if (data.lastOpenedMonth !== currentMonth) {
                // Save the concluding month to history before wiping
                if (data.lastOpenedMonth && data.payments && data.payments.length > 0) {
                    if (!data.history) data.history = [];
                    // Only push if not already archived (prevents duplicates in edge cases)
                    if (!data.history.find(h => h.month === data.lastOpenedMonth)) {
                        data.history.push({
                            month: data.lastOpenedMonth,
                            paidStatus: data.paidStatus[data.lastOpenedMonth] || {},
                            paymentsSnapshot: [...data.payments]
                        });
                    }
                }

                // Wipe ALL paid statuses for the new month
                data.paidStatus = {};
                data.paidStatus[currentMonth] = {};
                data.lastOpenedMonth = currentMonth;
                await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            }
            setAppData(data);
        } catch (e) {
            console.error("Failed to load data", e);
        }
    };

    const saveData = async (newData) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
            setAppData(newData);
            if (newData.settings && newData.settings.pushEnabled) {
                scheduleNotifications(newData);
            } else {
                Notifications.cancelAllScheduledNotificationsAsync();
            }
        } catch (e) {
            console.error("Failed to save data", e);
        }
    };

    const scheduleNotifications = async (data) => {
        await Notifications.cancelAllScheduledNotificationsAsync();

        if (!data.settings || !data.settings.pushEnabled) return;

        const currentMonth = getCurrentMonthStr();
        const settings = data.settings;
        const [hourStr, minStr] = (settings.reminderTime || "12:00").split(":");
        const hour = parseInt(hourStr, 10) || 12;
        const minute = parseInt(minStr, 10) || 0;

        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonthIdx = now.getMonth();

        for (let p of data.payments) {
            // Sadece ödenmemişleri (veya o aya ait paidStatus'ü false/undefined olanları) kur
            const isPaidThisMonth = data.paidStatus[currentMonth] && data.paidStatus[currentMonth][p.id];
            if (!isPaidThisMonth) {
                // Faturanın bu ayki ödeme günü
                let targetDate = new Date(currentYear, currentMonthIdx, p.tarih, hour, minute, 0);

                // Ayarlanmış gün sayısı kadar geriye git (Örn: 1 gün önceden ayarlandıysa)
                const daysToSubtract = settings.reminderDays || 0;
                targetDate.setDate(targetDate.getDate() - daysToSubtract);

                // Eğer hedeflenen bildirim zamanı henüz geçmediyse, kur.
                if (targetDate > now) {
                    await Notifications.scheduleNotificationAsync({
                        content: {
                            title: t('pushTitle'),
                            body: t('pushBody', { amount: p.miktar, type: p.tip, who: p.kim }),
                            sound: 'default'
                        },
                        trigger: {
                            type: Notifications.SchedulableTriggerInputTypes.DATE,
                            date: targetDate,
                        },
                    });
                }
            }
        }
    };

    const isPaid = (paymentId) => {
        const currentMonth = getCurrentMonthStr();
        if (!appData.paidStatus[currentMonth]) return false;
        return !!appData.paidStatus[currentMonth][paymentId];
    };

    const togglePaid = (paymentId) => {
        const currentMonth = getCurrentMonthStr();
        const newData = { ...appData };

        if (!newData.paidStatus[currentMonth]) {
            newData.paidStatus[currentMonth] = {};
        }

        const currentStatus = !!newData.paidStatus[currentMonth][paymentId];
        newData.paidStatus[currentMonth][paymentId] = !currentStatus;
        saveData(newData);
    };

    const deletePayment = (id) => {
        Alert.alert(
            t('deleteTitle'),
            t('deleteConfirm'),
            [
                { text: t('cancel'), style: "cancel" },
                {
                    text: t('delete'),
                    style: "destructive",
                    onPress: () => {
                        const newData = { ...appData };
                        newData.payments = newData.payments.filter(p => p.id !== id);
                        saveData(newData);
                    }
                }
            ]
        );
    };

    const openModal = (payment = null) => {
        if (payment) {
            setEditingId(payment.id);
            setFormMiktar(payment.miktar.toString());
            setFormKim(payment.kim);
            setFormTip(payment.tip);
            setFormTarih(payment.tarih.toString());
            setFormNot(payment.not || '');
        } else {
            setEditingId(null);
            setFormMiktar('');
            setFormKim('');
            setFormTip('');
            setFormTarih('');
            setFormNot('');
        }
        setModalVisible(true);
    };

    const savePayment = () => {
        if (!formMiktar || !formKim || !formTip || !formTarih) {
            Alert.alert(t('errorTitle'), t('errorRequired'));
            return;
        }

        const newPayment = {
            id: editingId || Date.now().toString(),
            miktar: parseFloat(formMiktar.replace(',', '.')),
            kim: formKim,
            tip: formTip,
            tarih: parseInt(formTarih, 10),
            not: formNot
        };

        const newData = { ...appData };
        if (editingId) {
            const index = newData.payments.findIndex(p => p.id === editingId);
            if (index > -1) {
                newData.payments[index] = newPayment;
            }
        } else {
            newData.payments.push(newPayment);
        }

        saveData(newData);
        setModalVisible(false);
    };

    const checkReminders = () => {
        const today = new Date();
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);

        const todayDay = today.getDate();
        const tomorrowDay = tomorrow.getDate();

        let hasReminder = false;
        for (let p of appData.payments) {
            if (!isPaid(p.id)) {
                if (p.tarih === todayDay || p.tarih === tomorrowDay) {
                    hasReminder = true;
                    break;
                }
            }
        }
        return hasReminder;
    };

    // Render components
    const renderHeader = () => (
        <View style={styles.header}>
            <View style={styles.headerLeftControls}>
                <TouchableOpacity
                    onPress={() => setHistoryModalVisible(true)}
                    style={styles.historyBtn}
                    hitSlop={{ top: 20, bottom: 20, left: 10, right: 10 }}
                >
                    <Feather name="clock" size={24} color={COLORS.textSecondary} />
                </TouchableOpacity>
                <TouchableOpacity
                    onPress={() => setSettingsModalVisible(true)}
                    style={styles.historyBtn}
                    hitSlop={{ top: 20, bottom: 20, left: 10, right: 10 }}
                >
                    <Feather name="settings" size={24} color={COLORS.textSecondary} />
                </TouchableOpacity>
            </View>
            <Text style={styles.headerTitle}>{t('appTitle')}</Text>

            <TouchableOpacity
                onPress={() => openModal()}
                style={styles.addButton}
                hitSlop={{ top: 20, bottom: 20, left: 20, right: 20 }}
            >
                <Feather name="plus" size={24} color={COLORS.primary} />
            </TouchableOpacity>
        </View>
    );

    const renderReminderBanner = () => {
        if (!checkReminders()) return null;
        return (
            <View style={styles.banner}>
                <Text style={styles.bannerText}>
                    <Text style={{ fontWeight: 'bold' }}>{t('reminderBanner')} </Text>{t('reminderBannerText')}
                </Text>
            </View>
        );
    };

    const renderTableHeader = () => (
        <View style={styles.tableHeader}>
            <View style={styles.checkContainer} />
            <Text style={[styles.thText, styles.colMiktar]}>{t('tableAmount')}</Text>
            <Text style={[styles.thText, styles.colKim]}>{t('tableWho')}</Text>
            <Text style={[styles.thText, styles.colTip]}>{t('tableType')}</Text>
            <Text style={[styles.thText, styles.colTarih]}>{t('tableDate')}</Text>
            <Text style={[styles.thText, styles.colNot]}>{t('tableNote')}</Text>
        </View>
    );

    const renderItem = ({ item }) => {
        const itemPaid = isPaid(item.id);
        const textColor = itemPaid ? COLORS.paidText : COLORS.unpaidText;

        return (
            <TouchableOpacity
                style={[
                    styles.row,
                    itemPaid ? styles.rowPaid : styles.rowUnpaid
                ]}
                onPress={() => togglePaid(item.id)}
                activeOpacity={0.7}
            >
                <View style={[styles.checkContainer, {
                    backgroundColor: itemPaid ? 'rgba(76,175,80,0.12)' : 'rgba(255,82,82,0.12)',
                    borderRadius: 6,
                    margin: 2,
                }]}>
                    <Feather
                        name={itemPaid ? 'check' : 'x'}
                        size={16}
                        color={textColor}
                    />
                </View>
                <Text style={[styles.cellText, styles.colMiktar, { fontWeight: 'bold', color: textColor }]}>{item.miktar}</Text>
                <Text style={[styles.cellText, styles.colKim, { color: textColor }]}>{item.kim}</Text>
                <Text style={[styles.cellText, styles.colTip, { color: textColor }]}>{item.tip}</Text>
                <Text style={[styles.cellText, styles.colTarih, { fontWeight: 'bold', fontSize: 16, color: textColor }]}>{item.tarih}</Text>
                <Text style={[styles.cellText, styles.colNot, { color: textColor }]} numberOfLines={1}>{item.not}</Text>

                <View style={styles.actionsBox}>
                    <TouchableOpacity onPress={() => openModal(item)} style={styles.iconBtn}>
                        <Feather name="edit-2" size={16} color={textColor} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => deletePayment(item.id)} style={styles.iconBtn}>
                        <Feather name="trash-2" size={16} color={textColor} />
                    </TouchableOpacity>
                </View>
            </TouchableOpacity>
        );
    };

    const sortedPayments = [...appData.payments].sort((a, b) => a.tarih - b.tarih);

    return (
        <SafeAreaProvider>
            <SafeAreaView style={styles.container}>
                <StatusBar style="light" />
                {renderHeader()}

                <View style={styles.content}>
                    {renderReminderBanner()}

                    <View style={styles.tableContainer}>
                        {renderTableHeader()}
                        <FlatList
                            data={sortedPayments}
                            keyExtractor={(item) => item.id}
                            renderItem={renderItem}
                            ListEmptyComponent={
                                <View style={styles.emptyBox}>
                                    <Text style={styles.emptyText}>{t('emptyList1')}</Text>
                                    <Text style={styles.emptyText}>{t('emptyList2')}</Text>
                                </View>
                            }
                        />
                    </View>
                </View>

                {/* Modal directly coded in App.js for simplicity */}
                <Modal
                    visible={isModalVisible}
                    animationType="slide"
                    transparent={true}
                    onRequestClose={() => setModalVisible(false)}
                >
                    <View style={styles.modalOverlay}>
                        <View style={styles.modalContent}>
                            <Text style={styles.modalTitle}>{editingId ? t('editPayment') : t('addPayment')}</Text>

                            <Text style={styles.label}>{t('formAmount')}</Text>
                            <TextInput style={styles.input} keyboardType="numeric" placeholder={t('formAmountHolder')} placeholderTextColor="#666" value={formMiktar} onChangeText={setFormMiktar} />

                            <Text style={styles.label}>{t('formWho')}</Text>
                            <TextInput style={styles.input} placeholder={t('formWhoHolder')} placeholderTextColor="#666" value={formKim} onChangeText={setFormKim} />

                            <Text style={styles.label}>{t('formType')}</Text>
                            <TextInput style={styles.input} placeholder={t('formTypeHolder')} placeholderTextColor="#666" value={formTip} onChangeText={setFormTip} />

                            <Text style={styles.label}>{t('formDate')}</Text>
                            <TextInput style={styles.input} keyboardType="number-pad" placeholder={t('formDateHolder')} placeholderTextColor="#666" value={formTarih} onChangeText={setFormTarih} maxLength={2} />

                            <Text style={styles.label}>{t('formNot')}</Text>
                            <TextInput style={styles.input} placeholder={t('formNoteHolder')} placeholderTextColor="#666" value={formNot} onChangeText={setFormNot} />

                            <View style={styles.modalActions}>
                                <TouchableOpacity onPress={() => setModalVisible(false)} style={[styles.btn, styles.cancelBtn]}>
                                    <Text style={styles.cancelBtnText}>{t('cancel')}</Text>
                                </TouchableOpacity>
                                <TouchableOpacity onPress={savePayment} style={[styles.btn, styles.saveBtn]}>
                                    <Text style={styles.saveBtnText}>{t('save')}</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </Modal>

                {/* History Main Modal */}
                <Modal
                    visible={isHistoryModalVisible}
                    animationType="slide"
                    transparent={true}
                    onRequestClose={() => {
                        setHistoryModalVisible(false);
                        setSelectedHistoryMonth(null);
                    }}
                >
                    <View style={styles.modalOverlay}>
                        <View style={[styles.modalContent, { flex: 0.8 }]}>
                            <View style={styles.historyHeader}>
                                {selectedHistoryMonth && (
                                    <TouchableOpacity onPress={() => setSelectedHistoryMonth(null)} style={{ marginRight: 15 }}>
                                        <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
                                    </TouchableOpacity>
                                )}
                                <Text style={styles.modalTitle}>
                                    {selectedHistoryMonth ? t('historySpecific', { month: selectedHistoryMonth.month }) : t('historyTitle')}
                                </Text>
                            </View>

                            {!selectedHistoryMonth ? (
                                // List of Months
                                <FlatList
                                    data={[...(appData.history || [])].reverse()} // Show newest first
                                    keyExtractor={item => item.month}
                                    renderItem={({ item }) => (
                                        <TouchableOpacity
                                            style={styles.historyMonthItem}
                                            onPress={() => setSelectedHistoryMonth(item)}
                                        >
                                            <Feather name="folder" size={20} color={COLORS.secondary} />
                                            <Text style={styles.historyMonthText}>{item.month}</Text>
                                            <Feather name="chevron-right" size={20} color={COLORS.textSecondary} />
                                        </TouchableOpacity>
                                    )}
                                    ListEmptyComponent={
                                        <Text style={styles.emptyText}>{t('emptyHistory')}</Text>
                                    }
                                />
                            ) : (
                                // View Spcecific Month Data
                                <View style={{ flex: 1 }}>
                                    {renderTableHeader()}
                                    <FlatList
                                        data={[...selectedHistoryMonth.paymentsSnapshot].sort((a, b) => a.tarih - b.tarih)}
                                        keyExtractor={item => item.id}
                                        renderItem={({ item }) => {
                                            const itemPaid = !!selectedHistoryMonth.paidStatus[item.id];
                                            const textColor = itemPaid ? COLORS.paidText : COLORS.unpaidText;
                                            return (
                                                <View style={[styles.row, itemPaid ? styles.rowPaid : styles.rowUnpaid]}>
                                                    <View style={styles.checkContainer}>
                                                        {itemPaid && <Feather name="check" size={20} color={COLORS.paidText} />}
                                                    </View>
                                                    <Text style={[styles.cellText, styles.colMiktar, { fontWeight: 'bold', color: textColor }]}>{item.miktar}</Text>
                                                    <Text style={[styles.cellText, styles.colKim, { color: textColor }]}>{item.kim}</Text>
                                                    <Text style={[styles.cellText, styles.colTip, { color: textColor }]}>{item.tip}</Text>
                                                    <Text style={[styles.cellText, styles.colTarih, { fontWeight: 'bold', fontSize: 16, color: textColor }]}>{item.tarih}</Text>
                                                    <Text style={[styles.cellText, styles.colNot, { color: textColor }]} numberOfLines={1}>{item.not}</Text>
                                                </View>
                                            )
                                        }}
                                    />
                                </View>
                            )}

                            <View style={{ marginTop: 15, alignItems: 'flex-end' }}>
                                <TouchableOpacity
                                    onPress={() => {
                                        setHistoryModalVisible(false);
                                        setSelectedHistoryMonth(null);
                                    }}
                                    style={[styles.btn, styles.cancelBtn, { marginTop: 10, width: 120 }]}
                                >
                                    <Text style={styles.cancelBtnText}>{t('close')}</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </Modal>

                {/* Settings Modal */}
                <Modal
                    visible={isSettingsModalVisible}
                    animationType="slide"
                    transparent={true}
                    onRequestClose={() => setSettingsModalVisible(false)}
                >
                    <View style={styles.modalOverlay}>
                        <View style={styles.modalContent}>
                            <Text style={styles.modalTitle}>{t('settingsTitle')}</Text>

                            <View style={styles.settingRow}>
                                <Text style={styles.settingLabel}>{t('settingsPush')}</Text>
                                <Switch
                                    value={appData.settings.pushEnabled}
                                    onValueChange={async (val) => {
                                        if (val) {
                                            const granted = await requestNotificationPermissions();
                                            if (!granted) {
                                                Alert.alert(t('permDenied'), t('permDeniedBody'));
                                                return;
                                            }
                                        }
                                        const newData = { ...appData, settings: { ...appData.settings, pushEnabled: val } };
                                        saveData(newData);
                                    }}
                                    trackColor={{ false: "#767577", true: COLORS.primary }}
                                    thumbColor={appData.settings.pushEnabled ? "#fff" : "#f4f3f4"}
                                />
                            </View>

                            <Text style={styles.label}>{t('settingsDays')}</Text>
                            <View style={styles.daysSelectorRow}>
                                {[0, 1, 2, 3].map(days => (
                                    <TouchableOpacity
                                        key={days}
                                        style={[styles.dayOptionBtn, appData.settings.reminderDays === days && styles.dayOptionBtnActive]}
                                        onPress={() => {
                                            const newData = { ...appData, settings: { ...appData.settings, reminderDays: days } };
                                            saveData(newData);
                                        }}
                                    >
                                        <Text style={[styles.dayOptionText, appData.settings.reminderDays === days && styles.dayOptionTextActive]}>
                                            {days === 0 ? t('daySame') : t('dayX', { count: days })}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            <Text style={styles.label}>{t('settingsTime')}</Text>

                            <TouchableOpacity
                                style={styles.input}
                                onPress={() => setShowTimePicker(true)}
                            >
                                <Text style={{ color: '#fff', fontSize: 16 }}>{appData.settings.reminderTime}</Text>
                            </TouchableOpacity>

                            {showTimePicker && (
                                <DateTimePicker
                                    value={(() => {
                                        const [h, m] = (appData.settings.reminderTime || "12:00").split(":");
                                        const d = new Date();
                                        d.setHours(parseInt(h));
                                        d.setMinutes(parseInt(m));
                                        return d;
                                    })()}
                                    mode="time"
                                    is24Hour={true}
                                    display="spinner"
                                    onChange={(event, selectedDate) => {
                                        if (Platform.OS === 'android') {
                                            setShowTimePicker(false);
                                        }
                                        if (selectedDate) {
                                            const hh = selectedDate.getHours().toString().padStart(2, '0');
                                            const mm = selectedDate.getMinutes().toString().padStart(2, '0');
                                            const timeString = `${hh}:${mm}`;
                                            const newData = { ...appData, settings: { ...appData.settings, reminderTime: timeString } };
                                            saveData(newData);
                                        }
                                    }}
                                />
                            )}

                            <Text style={styles.label}>{t('language')}</Text>
                            <View style={[styles.daysSelectorRow, { marginBottom: 20 }]}>
                                <TouchableOpacity
                                    style={[styles.dayOptionBtn, i18n.language === 'tr' && styles.dayOptionBtnActive]}
                                    onPress={() => {
                                        i18n.changeLanguage('tr');
                                        const newData = { ...appData, settings: { ...appData.settings, language: 'tr' } };
                                        saveData(newData);
                                    }}
                                >
                                    <Text style={[styles.dayOptionText, i18n.language === 'tr' && styles.dayOptionTextActive]}>{t('turkish')}</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.dayOptionBtn, i18n.language === 'en' && styles.dayOptionBtnActive]}
                                    onPress={() => {
                                        i18n.changeLanguage('en');
                                        const newData = { ...appData, settings: { ...appData.settings, language: 'en' } };
                                        saveData(newData);
                                    }}
                                >
                                    <Text style={[styles.dayOptionText, i18n.language === 'en' && styles.dayOptionTextActive]}>{t('english')}</Text>
                                </TouchableOpacity>
                            </View>

                            <Text style={{ fontSize: 12, color: '#aaa', marginBottom: 20 }}>{t('settingsAutoSave')}</Text>

                            <TouchableOpacity
                                onPress={async () => {
                                    await Notifications.scheduleNotificationAsync({
                                        content: {
                                            title: "Test Bildirimi 🔔",
                                            body: "Bu başarılı bir test bildirimidir!",
                                            sound: 'default'
                                        },
                                        trigger: {
                                            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
                                            seconds: 1
                                        }, // 1 second literally
                                    });
                                }}
                                style={[styles.btn, { backgroundColor: COLORS.secondary, marginBottom: 20 }]}
                            >
                                <Text style={{ color: '#000', fontWeight: 'bold' }}>Test Bildirimi Gönder</Text>
                            </TouchableOpacity>

                            <View style={{ alignItems: 'flex-end' }}>
                                <TouchableOpacity onPress={() => setSettingsModalVisible(false)} style={[styles.btn, styles.cancelBtn, { width: 120 }]}>
                                    <Text style={styles.cancelBtnText}>{t('close')}</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </Modal>

            </SafeAreaView>
        </SafeAreaProvider>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: COLORS.background,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
        backgroundColor: 'rgba(30, 30, 30, 0.9)',
    },
    headerTitle: {
        fontSize: 22,
        fontWeight: 'bold',
        color: COLORS.textPrimary,
        marginLeft: 12
    },
    addButton: {
        padding: 10,
        borderRadius: 20,
        backgroundColor: 'rgba(187, 134, 252, 0.15)',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10,
    },
    historyBtn: {
        padding: 10,
        borderRadius: 20,
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    content: {
        flex: 1,
        padding: 12,
    },
    banner: {
        backgroundColor: '#e52e71',
        padding: 12,
        borderRadius: 8,
        marginBottom: 12,
        shadowColor: '#e52e71',
        shadowOpacity: 0.5,
        shadowRadius: 8,
        elevation: 5,
    },
    bannerText: {
        color: '#fff',
        fontSize: 14,
    },
    tableContainer: {
        flex: 1,
        backgroundColor: COLORS.surface,
        borderRadius: 12,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: COLORS.borderColor,
    },
    tableHeader: {
        flexDirection: 'row',
        paddingVertical: 12,
        paddingHorizontal: 8,
        backgroundColor: 'rgba(255, 255, 255, 0.03)',
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },
    thText: {
        fontSize: 10,
        textTransform: 'uppercase',
        color: COLORS.secondary,
        fontWeight: 'bold',
        letterSpacing: 0.5,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 16,
        paddingHorizontal: 8,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderColor,
    },
    rowUnpaid: {
        backgroundColor: COLORS.unpaidBg,
        borderBottomColor: COLORS.unpaidBorder,
    },
    rowPaid: {
        backgroundColor: COLORS.paidBg,
        borderBottomColor: COLORS.paidBorder,
    },
    settingLabel: {
        fontSize: 16,
        color: '#ffffff', // Explicitly pure white
        fontWeight: '500'
    },
    cellText: {
        fontSize: 14,
        color: 'white'
    },
    checkContainer: {
        width: 30,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // Columns
    colMiktar: { flex: 2 },
    colKim: { flex: 2.5 },
    colTip: { flex: 2 },
    colTarih: { flex: 1.5, textAlign: 'center' },
    colNot: { flex: 1.5, fontSize: 11, opacity: 0.9 },
    actionsBox: {
        flexDirection: 'row',
        position: 'absolute',
        right: 8,
        gap: 12,
    },
    iconBtn: {
        padding: 6,
        backgroundColor: 'rgba(0,0,0,0.2)',
        borderRadius: 4,
    },
    emptyBox: {
        padding: 40,
        alignItems: 'center',
    },
    emptyText: {
        color: COLORS.textSecondary,
        textAlign: 'center',
        marginTop: 8,
    },

    // Modal Styles
    modalOverlay: {
        flex: 1,
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.8)',
        padding: 20,
    },
    modalContent: {
        backgroundColor: 'rgba(30, 30, 30, 0.95)',
        borderRadius: 16,
        padding: 24,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
    },
    modalTitle: {
        fontSize: 20,
        color: COLORS.primary,
        fontWeight: 'bold',
        marginBottom: 20,
    },
    label: {
        color: '#e0e0e0', // Brighter gray
        fontSize: 14,
        fontWeight: '500',
        marginBottom: 8,
        marginTop: 16,
    },
    input: {
        backgroundColor: 'rgba(255,255,255,0.08)', // Lighter input background
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.2)', // More visible border 
        borderRadius: 8,
        padding: 14, // slightly larger touch target
        color: '#ffffff', // Explicit white text
        fontSize: 16,
    },
    modalActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        marginTop: 24,
        gap: 12,
    },
    dayOptionBtn: {
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.2)', // Brighter border for unselected
        backgroundColor: 'rgba(255,255,255,0.08)' // Slightly brighter background
    },
    dayOptionBtnActive: {
        borderColor: COLORS.primary,
        backgroundColor: 'rgba(187, 134, 252, 0.25)' // Slightly stronger presence
    },
    dayOptionText: {
        color: '#e0e0e0', // Brighter than secondary gray
        fontSize: 13,
        fontWeight: '600'
    },
    btn: {
        paddingVertical: 12,
        paddingHorizontal: 20,
        borderRadius: 8,
    },
    cancelBtn: {
        backgroundColor: 'transparent',
        borderWidth: 1,
        borderColor: COLORS.borderColor,
    },
    cancelBtnText: {
        color: COLORS.textPrimary,
        fontWeight: '600',
    },
    saveBtn: {
        backgroundColor: COLORS.primary,
    },
    saveBtnText: {
        color: '#000',
        fontWeight: 'bold',
    }
});
