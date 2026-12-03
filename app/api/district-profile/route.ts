import { NextResponse } from 'next/server';
import { getSupabaseAdminClient, getSupabaseClient } from '@/lib/supabase';
import { verifyAdminSession } from '@/lib/adminAuth';
import { hasAcceptableJsonSize, isSameOriginRequest } from '@/lib/requestSecurity';

const DEFAULT_PROFILE = {
    id: 1,
    district_name: 'Piskent tumani',
    hero_image: '',
    population: '',
    working_population: '',
    mahallas: '',
    area_km2: '',
    electricity_percent: '',
    gas_percent: '',
    water_percent: '',
    roads_percent: '',
    description: '',
    description_uz: '',
    description_ru: '',
    description_en: '',
    description_zh: '',
    mayor_name: '',
    mayor_photo: '',
    deputy_name: '',
    deputy_photo: '',
    investment_department_name: 'Investitsiyalar, sanoat va savdo bo‘limi',
    investment_head_name: '',
    investment_phone: '',
    investment_phone2: '',
    updated_at: null,
};

const ALLOWED_FIELDS = [
    'district_name',
    'hero_image',
    'population',
    'working_population',
    'mahallas',
    'area_km2',
    'electricity_percent',
    'gas_percent',
    'water_percent',
    'roads_percent',
    'description',
    'mayor_name',
    'mayor_photo',
    'deputy_name',
    'deputy_photo',
    'investment_department_name',
    'investment_head_name',
    'investment_phone',
    'investment_phone2',
];

export async function GET() {
    try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase
            .from('district_profile')
            .select('*')
            .eq('id', 1)
            .maybeSingle();

        if (error) throw error;

        return NextResponse.json({ ...DEFAULT_PROFILE, ...(data || {}) }, {
            headers: { 'Cache-Control': 'no-store' },
        });
    } catch (error: unknown) {
        return NextResponse.json(
            { success: false, error: `Ошибка чтения паспорта района: ${error instanceof Error ? error.message : 'Unknown error'}` },
            { status: 500 }
        );
    }
}

export async function PATCH(request: Request) {
    if (!isSameOriginRequest(request)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!hasAcceptableJsonSize(request)) {
        return NextResponse.json({ error: 'Request too large' }, { status: 413 });
    }
    if (!(await verifyAdminSession())) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return NextResponse.json({ error: 'Ожидается объект с полями паспорта.' }, { status: 400 });
        }
        const unknown = Object.keys(body).filter(key => !ALLOWED_FIELDS.includes(key));
        if (unknown.length || !Object.keys(body).length) {
            return NextResponse.json({ error: 'Передайте только поддерживаемые поля паспорта.' }, { status: 400 });
        }
        const supabase = getSupabaseAdminClient();
        const updateData = ALLOWED_FIELDS.reduce((acc: Record<string, unknown>, field) => {
            if (Object.prototype.hasOwnProperty.call(body || {}, field)) {
                acc[field] = body[field];
            }
            return acc;
        }, {});

        const { data, error } = await supabase
            .from('district_profile')
            .upsert({ id: 1, ...updateData, updated_at: new Date().toISOString() }, { onConflict: 'id' })
            .select('*')
            .single();

        if (error) throw error;

        return NextResponse.json({ success: true, profile: { ...DEFAULT_PROFILE, ...data } });
    } catch (error: unknown) {
        return NextResponse.json(
            { success: false, error: `Ошибка обновления паспорта района: ${error instanceof Error ? error.message : 'Unknown error'}` },
            { status: 500 }
        );
    }
}
