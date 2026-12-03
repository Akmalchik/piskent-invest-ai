import type { PlotRecord } from '@/lib/plotTypes';
import { quarantineHistoricalAuctionFields } from '@/lib/auctionDataIntegrity';
import { NextResponse } from 'next/server';
import { getSupabaseAdminClient, getSupabaseClient } from '@/lib/supabase';
import fs from 'fs';
import path from 'path';
import { verifyAdminSession } from '@/lib/adminAuth';
import { hasAcceptableJsonSize, isSameOriginRequest } from '@/lib/requestSecurity';

const PROPERTY_TYPES = ['land', 'building', 'land_building'];

function plotsResponse(data: PlotRecord[], source = 'supabase') {
    return NextResponse.json(data, {
        headers: {
            'Cache-Control': 'private, no-store',
            'Vary': 'Cookie',
            'X-Data-Source': source,
        },
    });
}

function getPlotImage(plot: PlotRecord) {
    return plot.image || plot.image_url || plot.photo_url || null;
}

function normalizePropertyType(value: unknown) {
    const normalizedValue = String(value || '').trim();
    return PROPERTY_TYPES.includes(normalizedValue) ? normalizedValue : 'land';
}

function normalizeBuildingArea(value: unknown) {
    if (value === undefined || value === null || value === '') return null;

    const numericValue = Number(value);
    return Number.isFinite(numericValue) ? numericValue : null;
}

function normalizePlot(plot: PlotRecord) {
    const incomingPropertyType = plot.property_type !== undefined ? plot.property_type : plot.propertyType;
    const incomingBuildingArea = plot.building_area_m2 !== undefined ? plot.building_area_m2 : plot.buildingAreaM2;

    return {
        ...plot,
        image: getPlotImage(plot),
        auksionUrl: plot.auksionUrl || plot.auksion_url || plot.auction_url,
        ownership_type: plot.ownership_type || plot.ownershipType,
        property_type: normalizePropertyType(incomingPropertyType),
        building_area_m2: normalizeBuildingArea(incomingBuildingArea),
        polygonCoordinates: plot.polygonCoordinates || plot.polygon_coords,
    };
}

class InvalidPlot extends Error {}

function inputObject(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new InvalidPlot('Запрос должен содержать один объект.');
    }
    return value as Record<string, unknown>;
}

function parseId(value: unknown): number {
    const id = typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
        throw new InvalidPlot('Неверный ID объекта.');
    }
    return id;
}

async function readInput(request: Request) {
    return inputObject(await request.json().catch(() => null));
}

function normalizePlotForDb(input: Record<string, unknown>, creating: boolean) {
    const output: Record<string, unknown> = {};
    if (creating || 'name' in input) {
        if (typeof input.name !== 'string' || !input.name.trim()) throw new InvalidPlot('Введите название объекта.');
        output.name = input.name.trim();
    }

    for (const key of ['area', 'building_area_m2']) {
        if (!(key in input)) continue;
        const value = input[key];
        if (value === null && key === 'building_area_m2') {
            output[key] = null;
        } else if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
            throw new InvalidPlot('Площадь должна быть положительным числом.');
        } else {
            output[key] = value;
        }
    }

    for (const key of ['industry', 'status', 'ownership_type', 'property_type']) {
        if (!(key in input)) continue;
        const value = input[key];
        if (typeof value !== 'string' || (key === 'property_type' && !PROPERTY_TYPES.includes(value))) {
            throw new InvalidPlot('Недопустимое значение поля ' + key);
        }
        output[key] = value;
    }

    for (const key of ['image', 'auksionUrl']) {
        if (!(key in input)) continue;
        const value = input[key];
        if (typeof value !== 'string') throw new InvalidPlot('Недопустимая ссылка.');
        if (value) {
            try {
                const url = new URL(value);
                if (url.protocol !== 'https:' || (key === 'auksionUrl' &&
                    url.hostname !== 'e-auksion.uz' && !url.hostname.endsWith('.e-auksion.uz'))) throw new Error();
            } catch {
                throw new InvalidPlot(key === 'image' ? 'Фото должно использовать HTTPS.' : 'Ссылка должна вести на e-auksion.uz по HTTPS.');
            }
        }
        output[key] = value;
    }

    if ('infrastructure' in input) {
        const infra = inputObject(input.infrastructure);
        if (Object.values(infra).some(value => value !== null && !['string', 'number', 'boolean'].includes(typeof value))) {
            throw new InvalidPlot('Неверные данные инфраструктуры.');
        }
        output.infrastructure = infra;
    }

    if ('polygonCoordinates' in input) {
        const coordinates = input.polygonCoordinates;
        if (!Array.isArray(coordinates) || coordinates.length !== 1 ||
            !Array.isArray(coordinates[0]) || coordinates[0].length !== 2) throw new InvalidPlot('Укажите одну точку на карте.');
        const [lat, lng] = coordinates[0];
        if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) ||
            Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) throw new InvalidPlot('Неверные координаты.');
        output.polygonCoordinates = coordinates;
    }

    if (creating && (!output.area || !output.image || !output.polygonCoordinates)) {
        throw new InvalidPlot('Для нового объекта укажите площадь, фото и точку на карте.');
    }
    if (Object.keys(output).length === 0) throw new InvalidPlot('Нет полей для сохранения.');
    return output;
}

function writeError(error: unknown) {
    if (error instanceof InvalidPlot) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
        return NextResponse.json({ success: false, error: 'Запись с таким ID уже существует. Повторите добавление.' }, { status: 409 });
    }
    console.error('Plot write failed', error);
    return NextResponse.json({ success: false, error: 'Не удалось выполнить операцию с участком.' }, { status: 500 });
}

function notFound() {
    return NextResponse.json({ success: false, error: 'Участок больше не найден. Обновите список.' }, { status: 404 });
}

async function authorizeMutation(request: Request) {
    if (!isSameOriginRequest(request)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!hasAcceptableJsonSize(request)) {
        return NextResponse.json({ error: 'Request too large' }, { status: 413 });
    }
    if (!(await verifyAdminSession())) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return null;
}

function readLocalPlots() {
    const filePath = path.join(process.cwd(), 'public', 'fallback_plots.json');
    const parsedData = JSON.parse(fs.readFileSync(filePath, 'utf8'));

    if (!Array.isArray(parsedData)) {
        throw new Error('Local plots fallback must contain an array');
    }

    return parsedData.map(normalizePlot);
}

export async function GET(request: Request) {
    const adminRaw = new URL(request.url).searchParams.get('adminRaw') === '1';
    if (adminRaw && !(await verifyAdminSession())) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'private, no-store', 'Vary': 'Cookie' } });
    }
    try {
        const { data: plots, error } = await getSupabaseClient()
            .from('piskent_plots').select('*').order('id', { ascending: true });
        if (error) throw error;
        const normalized = (plots ?? []).map(normalizePlot);
        return plotsResponse(adminRaw ? normalized : normalized.map(quarantineHistoricalAuctionFields));
    } catch (error) {
        console.error('Supabase plots read failed', error);
        if (adminRaw) {
            return NextResponse.json({ error: 'Рабочая база недоступна.' }, { status: 503 });
        }
        try {
            return plotsResponse(readLocalPlots().map(quarantineHistoricalAuctionFields), 'local-fallback');
        } catch (fallbackError) {
            console.error('Plot fallback failed', fallbackError);
            return NextResponse.json({ error: 'Не удалось загрузить участки.' }, { status: 503 });
        }
    }
}

export async function POST(request: Request) {
    const authError = await authorizeMutation(request);
    if (authError) return authError;
    try {
        const input = await readInput(request);
        const plot = { id: parseId(input.id), ...normalizePlotForDb(input, true) };
        const { data, error } = await getSupabaseAdminClient()
            .from('piskent_plots').insert(plot).select('*').single();
        if (error) throw error;
        return NextResponse.json({ success: true, plot: normalizePlot(data) }, { status: 201 });
    } catch (error) {
        return writeError(error);
    }
}

export async function PATCH(request: Request) {
    const authError = await authorizeMutation(request);
    if (authError) return authError;
    try {
        const input = await readInput(request);
        const id = parseId(input.id);
        const fields = normalizePlotForDb(input, false);
        const { data, error } = await getSupabaseAdminClient()
            .from('piskent_plots').update(fields).eq('id', id).select('*').maybeSingle();
        if (error) throw error;
        if (!data) return notFound();
        return NextResponse.json({ success: true, plot: normalizePlot(data) });
    } catch (error) {
        return writeError(error);
    }
}

export async function DELETE(request: Request) {
    const authError = await authorizeMutation(request);
    if (authError) return authError;
    try {
        const id = parseId((await readInput(request)).id);
        const { data, error } = await getSupabaseAdminClient()
            .from('piskent_plots').delete().eq('id', id).select('id').maybeSingle();
        if (error) throw error;
        if (!data) return notFound();
        return NextResponse.json({ success: true, id: data.id });
    } catch (error) {
        return writeError(error);
    }
}
