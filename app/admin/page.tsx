'use client';

import { SITE_NAME } from '@/lib/siteCopy';
/// <reference types="react" />
import React, { useState, useEffect, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import type { PlotRecord } from '@/lib/plotTypes';
import dynamic from 'next/dynamic';

// Загружаем карту динамически для админки, исключая ошибки рендеринга на сервере (SSR)
const MyInvestmentMap = dynamic(() => import('../components/MyInvestmentMap'), {
    ssr: false,
    loading: () => <div className="w-full h-full bg-[#0b1329] flex items-center justify-center text-xs text-slate-400">Xarita yuklanmoqda...</div>
});

const OWNERSHIP_TYPE_OPTIONS = [
    '🏛 Davlat obyekti',
    '⚖️ E-Auksion',
    '🏢 Xususiy obyekt'
];
const PROPERTY_TYPE_OPTIONS = [
    { value: 'land', label: 'Yer maydoni' },
    { value: 'building', label: 'Bino' },
    { value: 'land_building', label: 'Bino va yer maydoni' }
];
const BASIC_INFRA_OPTIONS = ['Mavjud', 'Mavjud emas', 'Aniqlanmoqda'];
const ROAD_INFRA_OPTIONS = ['Asfalt', 'Shag‘al', 'Tuproq yo‘l', 'Aniqlanmoqda'];
const normalizePropertyType = (value: unknown) => {
    const normalizedValue = String(value || '').trim();
    return PROPERTY_TYPE_OPTIONS.some((option) => option.value === normalizedValue) ? normalizedValue : 'land';
};
const normalizeInfraOption = (value: unknown, options: string[]) => {
    const normalizedValue = String(value || '').trim();
    return options.includes(normalizedValue) ? normalizedValue : 'Aniqlanmoqda';
};

const compressImage = (file: File) => new Promise<File>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const scale = Math.min(1, 1200 / image.naturalWidth, 1200 / image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

        const context = canvas.getContext('2d');
        if (!context) {
            reject(new Error('Rasmni siqib bo‘lmadi.'));
            return;
        }

        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const supportsWebp = canvas.toDataURL('image/webp').startsWith('data:image/webp');
        const outputType = supportsWebp ? 'image/webp' : 'image/jpeg';

        canvas.toBlob((blob) => {
            if (!blob) {
                reject(new Error('Rasmni siqib bo‘lmadi.'));
                return;
            }

            const extension = outputType === 'image/webp' ? 'webp' : 'jpg';
            resolve(new File([blob], `plot-image.${extension}`, { type: outputType }));
        }, outputType, 0.75);
    };

    image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Rasm faylini ochib bo‘lmadi.'));
    };
    image.src = objectUrl;
});

export default function AdminPage() {
    // Внутренняя языковая переменная проекта
    const lang = 'uz';
    const [inputPassword, setInputPassword] = useState('');
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [isSessionChecked, setIsSessionChecked] = useState(false);
    const [loginError, setLoginError] = useState('');
    const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setLoginError('');

        try {
            const response = await fetch('/api/admin/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: inputPassword }),
            });

            if (!response.ok) {
                setLoginError(response.status === 401 ? 'Секретный код неверный!' : 'Не удалось выполнить вход.');
                return;
            }

            setInputPassword('');
            setIsMounted(false);
            setIsAuthenticated(true);
        } catch {
            setLoginError('Не удалось выполнить вход.');
        }
    };

    // Стейты для управления массивом лотов и выбранным ID лота
    const [plots, setPlots] = useState<PlotRecord[]>([]);
    const [editingPlot, setEditingPlot] = useState<PlotRecord | null>(null);
    const [loadError, setLoadError] = useState('');
    const [loadVersion, setLoadVersion] = useState(0);
    const [saving, setSaving] = useState(false);
    const [locationChanged, setLocationChanged] = useState(false);
    const [isMounted, setIsMounted] = useState(false);
    // Поля формы для ручного создания нового объекта (оригинальная верстка и стейты Акмаля)
    const [name, setName] = useState('');
    const [area, setArea] = useState('');
    const [buildingAreaM2, setBuildingAreaM2] = useState('');
    const [industry, setIndustry] = useState('Production');
    const [status, setStatus] = useState('Mavjud');
    const [ownershipType, setOwnershipType] = useState(OWNERSHIP_TYPE_OPTIONS[0]);
    const [propertyType, setPropertyType] = useState('land');
    const [auksionUrl, setAuksionUrl] = useState('');
    const [imageUrl, setImageUrl] = useState('');
    const [photoUploadStatus, setPhotoUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
    const [photoUploadMessage, setPhotoUploadMessage] = useState('');
    // Поля инфраструктуры лота
    const [gas, setGas] = useState('Mavjud');
    const [power, setPower] = useState('Mavjud');
    const [water, setWater] = useState('Mavjud');
    const [road, setRoad] = useState('Asfalt');

    // Стейты для хранения координат клика и показа успешного баннера
    const [markerCoords, setMarkerCoords] = useState<[number, number] | null>(null);
    const [successMessage, setSuccessMessage] = useState(false);

    useEffect(() => {
        fetch('/api/admin/session', { cache: 'no-store' })
            .then(response => response.ok ? response.json() : { authenticated: false })
            .then(data => setIsAuthenticated(Boolean(data.authenticated)))
            .catch(() => setIsAuthenticated(false))
            .finally(() => setIsSessionChecked(true));
    }, []);

    const resetForm = () => {
        setName('');
        setArea('');
        setBuildingAreaM2('');
        setIndustry('Production');
        setStatus('Mavjud');
        setOwnershipType(OWNERSHIP_TYPE_OPTIONS[0]);
        setPropertyType('land');
        setAuksionUrl('');
        setImageUrl('');
        setPhotoUploadStatus('idle');
        setPhotoUploadMessage('');
        setGas('Mavjud');
        setPower('Mavjud');
        setWater('Mavjud');
        setRoad('Asfalt');
        setMarkerCoords(null);
        setLocationChanged(false);
        setEditingPlot(null);
    };

    useEffect(() => {
        if (!isAuthenticated) return;
        const controller = new AbortController();
        fetch('/api/save-plots?adminRaw=1', { cache: 'no-store', signal: controller.signal })
            .then(async response => {
                if (response.status === 401) {
                    setIsAuthenticated(false);
                    throw new Error('Сессия истекла. Войдите снова.');
                }
                if (!response.ok || response.headers.get('X-Data-Source') !== 'supabase') {
                    throw new Error('Рабочая база недоступна. Резервные записи нельзя редактировать.');
                }
                const data: unknown = await response.json();
                if (!Array.isArray(data)) throw new Error('Список участков не получен.');
                if (!controller.signal.aborted) {
                    setPlots(data);
                    setLoadError('');
                }
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted) {
                    setPlots([]);
                    setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить участки.');
                }
            })
            .finally(() => { if (!controller.signal.aborted) setIsMounted(true); });
        return () => controller.abort();
    }, [isAuthenticated, loadVersion]);

    const handleMapClick = (lat: number, lng: number) => {
        // A map click is a pin, not a replacement for a surveyed boundary.
        const boundary = editingPlot?.polygonCoordinates ?? editingPlot?.polygon_coords;
        if (Array.isArray(boundary) && boundary.length >= 3 && Array.isArray(boundary[0])) return;
        setMarkerCoords([lat, lng]);
        setLocationChanged(true);
    };

    const handlePhotoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            setPhotoUploadStatus('error');
            setPhotoUploadMessage('Faqat JPG, PNG yoki WEBP rasm tanlang.');
            return;
        }

        if (file.size > 15 * 1024 * 1024) {
            setPhotoUploadStatus('error');
            setPhotoUploadMessage('Fayl juda katta. 15 MB gacha rasm yuklang.');
            return;
        }

        setPhotoUploadStatus('uploading');
        setPhotoUploadMessage('Yuklanmoqda...');

        try {
            const compressedFile = await compressImage(file);
            if (compressedFile.size > 2 * 1024 * 1024) {
                throw new Error('Rasm hajmi katta. Boshqa rasm tanlang.');
            }

            const formData = new FormData();
            formData.append('file', compressedFile);
            const response = await fetch('/api/upload-plot-image', {
                method: 'POST',
                body: formData,
            });
            const result = await response.json().catch(() => ({}));

            if (!response.ok || !result.imageUrl) {
                throw new Error(result.error || 'Rasmni yuklab bo‘lmadi.');
            }

            setImageUrl(result.imageUrl);
            setPhotoUploadStatus('success');
            setPhotoUploadMessage('Foto yuklandi');
        } catch (error) {
            setPhotoUploadStatus('error');
            setPhotoUploadMessage(error instanceof Error ? error.message : 'Xatolik yuz berdi');
        }
    };

    const handleSelectPlotForEdit = (plot: PlotRecord | null) => {
        if (!plot) { resetForm(); return; }
        const infrastructure = plot.infrastructure || {};
        const polygonCoordinates = plot.polygonCoordinates || plot.polygon_coords;
        const firstPoint = Array.isArray(polygonCoordinates?.[0])
            ? polygonCoordinates[0]
            : polygonCoordinates;

        setEditingPlot(plot);
        setLocationChanged(false);
        setName(plot.name || '');
        setArea(plot.area !== undefined && plot.area !== null ? String(plot.area) : '');
        setBuildingAreaM2(plot.building_area_m2 !== undefined && plot.building_area_m2 !== null ? String(plot.building_area_m2) : String(plot.buildingAreaM2 ?? ''));
        setImageUrl(plot.image || plot.image_url || plot.photo_url || '');
        setAuksionUrl(plot.auksionUrl || plot.auksion_url || plot.auction_url || '');
        setIndustry(plot.industry || 'Production');
        setStatus(plot.status || 'Mavjud');
        setOwnershipType(plot.ownership_type || OWNERSHIP_TYPE_OPTIONS[0]);
        setPropertyType(normalizePropertyType(plot.property_type || plot.propertyType));
        setGas(normalizeInfraOption(infrastructure.gas, BASIC_INFRA_OPTIONS));
        setPower(normalizeInfraOption(infrastructure.power || infrastructure.electricity, BASIC_INFRA_OPTIONS));
        setWater(normalizeInfraOption(infrastructure.water, BASIC_INFRA_OPTIONS));
        setRoad(normalizeInfraOption(infrastructure.road, ROAD_INFRA_OPTIONS));

        if (Array.isArray(firstPoint) && firstPoint.length >= 2) {
            setMarkerCoords([Number(firstPoint[0]), Number(firstPoint[1])]);
        } else {
            setMarkerCoords(null);
        }
    };


    const writePlot = async (method: 'POST' | 'PATCH' | 'DELETE', values: Record<string, unknown>) => {
        const response = await fetch('/api/save-plots', {
            method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values)
        });
        const data = await response.json().catch(() => null);
        if (response.status === 401) {
            resetForm();
            setIsMounted(false);
            setIsAuthenticated(false);
        }
        if (!response.ok || !data?.success) {
            throw new Error(data?.error || `Ошибка сервера: ${response.status}`);
        }
        return data as { success: true; plot?: PlotRecord; id?: PlotRecord['id'] };
    };

    const handleSavePlot = async (e: React.FormEvent) => {
        e.preventDefault();
        if (saving || !isMounted || loadError) return;
        const areaValue = Number(area);
        const buildingValue = buildingAreaM2 ? Number(buildingAreaM2) : null;
        if (!name.trim() || !Number.isFinite(areaValue) || areaValue <= 0 || !imageUrl ||
            (buildingValue !== null && (!Number.isFinite(buildingValue) || buildingValue <= 0)) ||
            (!editingPlot && !markerCoords)) {
            alert('Укажите название, положительную площадь и фото. Для нового участка поставьте точку на карте.');
            return;
        }

        const fields = {
            id: editingPlot?.id ?? Date.now(),
            name: name.trim(),
            area: areaValue,
            building_area_m2: buildingValue,
            industry, status, ownership_type: ownershipType, property_type: propertyType,
            image: imageUrl, auksionUrl: auksionUrl || '',
            infrastructure: { ...editingPlot?.infrastructure, gas, power, water, road },
            ...((!editingPlot || locationChanged) && markerCoords ? { polygonCoordinates: [markerCoords] } : {}),
        };
        setSaving(true);
        try {
            const { plot } = await writePlot(editingPlot ? 'PATCH' : 'POST', fields);
            if (!plot) throw new Error('Сервер не вернул сохранённый участок.');
            setPlots(prev => [plot, ...prev.filter(item => String(item.id) !== String(plot.id))]);
            setSuccessMessage(true);
            resetForm();
            setTimeout(() => setSuccessMessage(false), 4000);
        } catch (err: unknown) {
            alert(`Не удалось сохранить участок: ${err instanceof Error ? err.message : 'Неизвестная ошибка'}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDeletePlot = async () => {
        if (!editingPlot || saving || loadError) return;
        if (!window.confirm('Вы действительно хотите удалить этот объект? Это действие нельзя отменить.')) return;
        setSaving(true);
        try {
            const { id } = await writePlot('DELETE', { id: editingPlot.id });
            setPlots(prev => prev.filter(plot => String(plot.id) !== String(id)));
            setSuccessMessage(true);
            resetForm();
            setTimeout(() => setSuccessMessage(false), 4000);
        } catch (err: unknown) {
            alert(`Ошибка при удалении объекта: ${err instanceof Error ? err.message : 'Неизвестная ошибка'}`);
        } finally {
            setSaving(false);
        }
    };

    const handleLogout = async () => {
        try {
            const response = await fetch('/api/admin/logout', { method: 'POST' });
            if (!response.ok) throw new Error();
            setIsAuthenticated(false);
            setIsMounted(false);
            setPlots([]);
            setLoadError('');
            resetForm();
        } catch {
            alert('Не удалось выйти из админки. Повторите попытку.');
        }
    };

    // 1. Добавляем проверку условия перед твоим новым кодом:
    if (!isSessionChecked) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-slate-900 p-4 font-sans text-sm text-slate-400">
                Проверка сессии...
            </div>
        );
    }

    if (!isAuthenticated) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-slate-900 p-4 font-sans">
                <form onSubmit={handleLogin} className="bg-slate-800 p-8 rounded-2xl shadow-xl max-w-sm w-full border border-slate-700">
                    <div className="flex items-center gap-2 mb-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                        <h2 className="text-xl font-bold text-white tracking-tight">{SITE_NAME}</h2>
                    </div>
                    <p className="text-xs text-slate-400 mb-6 font-medium">Вход в панель управления хокимията</p>

                    <input
                        type="password"
                        placeholder="Секретный код доступа"
                        value={inputPassword}
                        onChange={(e) => setInputPassword(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition mb-4 text-black"
                    />

                    {loginError && (
                        <p className="mb-4 text-xs font-medium text-red-400" role="alert">{loginError}</p>
                    )}

                    <button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2.5 rounded-xl text-sm transition-all shadow-lg shadow-emerald-900/20">
                        Войти в систему
                    </button>
                </form>
            </div>
        );
    } // <-- Обязательно закрываем фигурную скобку условия здесь!

    // 2. Дальше идет твой главный нетронутый return страницы:
    return (
        <div className="flex h-screen w-full bg-[#030712] text-slate-100 font-sans overflow-hidden">

            {/* СЕКЦИЯ ИНТЕРФЕЙСА И ФОРМЫ СЛЕВА */}
            <div className="w-1/2 h-full bg-[#0b1329] border-r border-slate-800 p-6 flex flex-col justify-between overflow-y-auto custom-scrollbar">
                <div>
                    <div className="flex justify-between items-center pb-4 border-b border-slate-800 mb-6">
                        <div>
                            <h1 className="text-base font-black text-white uppercase tracking-wider">{SITE_NAME}</h1>
                            <p className="text-[10px] text-cyan-400 font-bold uppercase tracking-widest mt-0.5">Админ-панель отдела инвестиций</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={handleLogout} disabled={saving} className="px-3 py-1.5 bg-slate-800 rounded-xl text-[11px]">Выйти</button>
                            <Link href="/admin/audit" className="px-3 py-1.5 bg-emerald-900/60 hover:bg-emerald-800 rounded-xl text-[11px] font-bold text-emerald-200 transition-all">Аудит базы ↗</Link>
                        <Link href="/" className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-xl text-[11px] font-bold text-slate-300 transition-all">
                            ◀ На сайт инвестора
                        </Link>
                        </div>
                    </div>

                    {loadError && <div role="alert" className="mb-4 text-sm text-red-300">
                        {loadError} <button type="button" className="underline" onClick={() => setLoadVersion(v => v + 1)}>Повторить</button>
                    </div>}
                    {successMessage && (
                        <div className="mb-4 p-3 bg-emerald-950/80 border border-emerald-800 text-emerald-300 text-xs rounded-xl font-bold animate-fade-in">
                            🎉 Данные успешно сохранены в общую базу проекта!
                        </div>
                    )}



                    <label className="mb-4 block text-xs">
                        Объект для редактирования
                        <select aria-label="Объект для редактирования" value={editingPlot ? String(editingPlot.id) : ''}
                            disabled={saving || Boolean(loadError)}
                            onChange={e => handleSelectPlotForEdit(plots.find(plot => String(plot.id) === e.target.value) ?? null)}
                            className="mt-1 block w-full rounded-lg border border-slate-700 bg-[#040814] p-2">
                            <option value="">Новый объект</option>
                            {plots.map(plot => <option key={plot.id} value={String(plot.id)}>{plot.name || String(plot.id)}</option>)}
                        </select>
                    </label>
                    {editingPlot && (editingPlot.polygonCoordinates ?? editingPlot.polygon_coords ?? []).length >= 3 &&
                        <p className="mb-3 text-xs text-slate-400">Существующие границы сохраняются при редактировании.</p>}
                    {/* ФОРМА ИНСТРУМЕНТА №2 */}
                    <form onSubmit={handleSavePlot} className="space-y-4 mt-4">
                        <div>
                            <label className="text-[10px] font-bold text-slate-400 block mb-1">НАЗВАНИЕ ОБЪЕКТА / ЛОТА</label>
                            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например: Новая текстильная фабрика" className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500" />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-bold text-slate-400 block mb-1">ПЛОЩАДЬ (В ГЕКТАРАХ)</label>
                                <input type="number" step="0.1" value={area} onChange={(e) => setArea(e.target.value)} placeholder="4.5" className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500" />
                            </div>
                            <div>
                                <label className="text-[10px] font-bold text-slate-400 block mb-1">Bino maydoni, m²</label>
                                <input type="number" step="0.1" value={buildingAreaM2} onChange={(e) => setBuildingAreaM2(e.target.value)} placeholder="Masalan: 450" className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500" />
                            </div>
                        </div>
                        <div>
                            <label className="text-[10px] font-bold text-slate-400 block mb-1">
                                URL ФОТО ОБЪЕКТА
                            </label>
                            <input
                                type="url"
                                value={imageUrl}
                                onChange={(e) => setImageUrl(e.target.value)}
                                placeholder="https://..."
                                className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                            />
                            <p className="mt-1 text-[10px] text-slate-500">
                                Faqat to‘g‘ridan-to‘g‘ri rasm havolasi kiriting: .jpg, .png, .webp
                            </p>
                            <label className="text-[10px] font-bold text-slate-400 block mt-3 mb-1">
                                Foto yuklash
                            </label>
                            <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                onChange={handlePhotoUpload}
                                disabled={photoUploadStatus === 'uploading'}
                                className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-900 file:px-3 file:py-1 file:text-xs file:font-bold file:text-cyan-100 disabled:opacity-60"
                            />
                            <p className="mt-1 text-[10px] text-slate-500">
                                JPG, PNG yoki WEBP. Rasm avtomatik siqiladi.
                            </p>
                            {photoUploadStatus !== 'idle' && (
                                <p className={`mt-1 text-[10px] font-bold ${photoUploadStatus === 'error' ? 'text-red-400' : photoUploadStatus === 'success' ? 'text-emerald-400' : 'text-cyan-400'}`}>
                                    {photoUploadMessage}
                                </p>
                            )}
                            {imageUrl && (
                                <img
                                    src={imageUrl}
                                    alt="Obyekt fotosi"
                                    className="mt-3 max-h-48 w-full rounded-xl border border-slate-800 object-cover"
                                />
                            )}
                        </div>
                        <div>
                            <label className="text-[10px] font-bold text-slate-400 block mb-1">
                                ССЫЛКА НА E-AUKSION / НЕОБЯЗАТЕЛЬНО
                            </label>
                            <input
                                type="url"
                                value={auksionUrl}
                                onChange={(e) => setAuksionUrl(e.target.value)}
                                placeholder="https://e-auksion.uz/..."
                                className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-bold text-slate-400 block mb-1">ОТРАСЛЬ БИЗНЕСА</label>
                                <select value={industry} onChange={(e) => setIndustry(e.target.value)} className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none cursor-pointer">
                                    <option value="Production">Sanoat (Производство)</option>
                                    <option value="Textile">To&apos;qimachilik (Текстиль)</option>
                                    <option value="Agro">Qishloq xo&apos;jaligi (Агро)</option>
                                    <option value="Logistics">Logistika (Транспорт)</option>
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-bold text-slate-400 block mb-1">ТЕКУЩИЙ СТАТУС ЗЕМЛИ</label>
                                <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none cursor-pointer">
                                    <option value="Mavjud">Mavjud (Свободен)</option>
                                    <option value="E-auksion">E-auksion (На торгах)</option>
                                    <option value="Band">Band (Зарезервирован)</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-[10px] font-bold text-slate-400 block mb-1">ФОРМА СОБСТВЕННОСТИ</label>
                                <select value={ownershipType} onChange={(e) => setOwnershipType(e.target.value)} className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none cursor-pointer">
                                    {OWNERSHIP_TYPE_OPTIONS.map((type) => (
                                        <option key={type} value={type}>{type}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="text-[10px] font-bold text-slate-400 block mb-1">Obyekt turi</label>
                                <select value={propertyType} onChange={(e) => setPropertyType(normalizePropertyType(e.target.value))} className="w-full bg-[#040814] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none cursor-pointer">
                                    {PROPERTY_TYPE_OPTIONS.map((option) => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                                </select>
                            </div>

                        </div>

                        <div className="bg-[#040814] p-4 rounded-xl border border-slate-800 space-y-3">
                            <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Подключение коммуникаций:</h3>
                            <div className="grid grid-cols-2 gap-3 text-xs">
                                <label className="block">
                                    <span className="text-[10px] font-bold text-slate-400 block mb-1">🔥 Gaz</span>
                                    <select value={gas} onChange={(e) => setGas(e.target.value)} className="w-full bg-[#0b1329] border border-slate-800 rounded-lg p-2 text-white cursor-pointer">
                                        {BASIC_INFRA_OPTIONS.map((option) => (
                                            <option key={option} value={option}>{option}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="block">
                                    <span className="text-[10px] font-bold text-slate-400 block mb-1">⚡ Elektr</span>
                                    <select value={power} onChange={(e) => setPower(e.target.value)} className="w-full bg-[#0b1329] border border-slate-800 rounded-lg p-2 text-white cursor-pointer">
                                        {BASIC_INFRA_OPTIONS.map((option) => (
                                            <option key={option} value={option}>{option}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="block">
                                    <span className="text-[10px] font-bold text-slate-400 block mb-1">💧 Suv</span>
                                    <select value={water} onChange={(e) => setWater(e.target.value)} className="w-full bg-[#0b1329] border border-slate-800 rounded-lg p-2 text-white cursor-pointer">
                                        {BASIC_INFRA_OPTIONS.map((option) => (
                                            <option key={option} value={option}>{option}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="block">
                                    <span className="text-[10px] font-bold text-slate-400 block mb-1">🛣 Yo‘l</span>
                                    <select value={road} onChange={(e) => setRoad(e.target.value)} className="w-full bg-[#0b1329] border border-slate-800 rounded-lg p-2 text-white cursor-pointer">
                                        {ROAD_INFRA_OPTIONS.map((option) => (
                                            <option key={option} value={option}>{option}</option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                        </div>

                        <div className="p-3 bg-cyan-950/20 border border-cyan-900/40 rounded-xl flex items-center justify-between">
                            <span className="text-[10px] text-slate-400 font-bold">ТОЧКА КЛИКА НА КАРТЕ:</span>
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded uppercase ${markerCoords ? 'bg-emerald-950 text-emerald-400' : 'bg-amber-950 text-amber-400'}`}>
                                {markerCoords ? `📌 Снято: ${markerCoords[0].toFixed(4)}` : '❌ Не отмечено'}
                            </span>
                        </div>

                        {editingPlot ? (
                            <div className="grid grid-cols-2 gap-3">
                                <button type="submit" disabled={saving || !isMounted || Boolean(loadError)} className="w-full py-3 disabled:opacity-50 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all">
                                    💾 Сохранить изменения
                                </button>
                                <button type="button" onClick={handleDeletePlot} disabled={saving || Boolean(loadError)} className="w-full py-3 bg-red-700 hover:bg-red-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all">
                                    Удалить объект
                                </button>
                            </div>
                        ) : (
                            <button type="submit" disabled={saving || !isMounted || Boolean(loadError)} className="w-full py-3 disabled:opacity-50 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all">
                                💾 Создать и внедрить в общую базу
                            </button>
                        )}
                    </form>

                </div>
            </div>

            {/* СЕКЦИЯ С ИНТЕРАКТИВНОЙ КАРТОЙ СПРАВА */}
            <div className="flex-1 h-full relative bg-[#040814]">
                {isMounted && (
                    <MyInvestmentMap
                        adminPlots={plots}
                        viewport={null}
                        selectedPlot={editingPlot}
                        onSelectPlot={handleSelectPlotForEdit}
                        lang={lang}
                        isAdminMode={true}
                        onMapClick={handleMapClick}
                        adminMarkerCoords={markerCoords}
                    />
                )}
            </div>
        </div>
    );
}
