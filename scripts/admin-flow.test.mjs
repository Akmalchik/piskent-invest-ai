// Run against Next started by this script, with a fake PostgREST backend only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { chromium } from 'playwright';

const plot = { id: 71, name: 'Existing plot', area: 1, image: 'https://example.com/plot.jpg', polygonCoordinates: [[40.89, 69.32]], budget: 42 };
let rows = new Map([[plot.id, { ...plot }]]);
let profile = { id: 1, district_name: 'Piskent tumani', mahallas: 23 };
let databaseDown = false;
let writes = 0;
const fake = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const method = request.method;
    const send = (status, body) => {
        response.writeHead(status, {'content-type': 'application/json'});
        response.end(JSON.stringify(body));
    };
    if (databaseDown) return send(503, { code: 'unavailable', message: 'Mock database down' });
    const auth = request.headers.apikey;
    if (!['test-anon', 'test-server'].includes(auth)) return send(401, {});
    if (method !== 'GET' && auth !== 'test-server') return send(403, {});
    const body = [];
    for await (const chunk of request) body.push(chunk);
    const input = body.length ? JSON.parse(Buffer.concat(body)) : null;
    const id = Number(url.searchParams.get('id')?.slice(3) ?? input?.id);
    const single = request.headers.accept?.includes('vnd.pgrst.object');
    const returnRow = row => send(200, single && row ? row : row ? [row] : []);
    if (url.pathname.endsWith('/district_profile')) {
        if (method === 'POST') { writes++; profile = { ...profile, ...input }; }
        return returnRow(profile);
    }
    if (!url.pathname.endsWith('/piskent_plots')) return send(404, {});
    if (method === 'GET') return send(200, [...rows.values()]);
    if (method === 'POST') {
        if (!input || Array.isArray(input)) return send(400, {});
        if (rows.has(input.id)) return send(409, { code: '23505', message: 'Already exists' });
        writes++;
        rows.set(input.id, input);
        return returnRow(input);
    }
    const current = rows.get(id);
    if (!current) return returnRow(null);
    if (method === 'PATCH') {
        writes++;
        const row = { ...current, ...input };
        rows.set(id, row);
        return returnRow(row);
    }
    if (method === 'DELETE') {
        writes++;
        rows.delete(id);
        return returnRow({ id });
    }
    return send(405, {});
});

async function startTest() {
    fake.listen(0, '127.0.0.1');
    await once(fake, 'listening');
    const reserve = createServer().listen(0, '127.0.0.1');
    await once(reserve, 'listening');
    const port = reserve.address().port;
    await new Promise(resolve => reserve.close(resolve));
    const origin = 'http://127.0.0.1:' + port;
    const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)], {
        // Never inherit production credentials into this test.
        env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            NODE_ENV: 'development',
            NEXT_TELEMETRY_DISABLED: '1',
            SUPABASE_URL: 'http://127.0.0.1:' + fake.address().port,
            SUPABASE_ANON_KEY: 'test-anon',
            SUPABASE_SERVICE_ROLE_KEY: 'test-server',
            ADMIN_PASSWORD: 'local-test-only',
            ADMIN_SESSION_SECRET: 'local-session-signing-secret-only',
            SITE_URL: origin,
        },
        stdio: ['ignore','pipe','pipe'],
    });
    let log = '';
    for (const stream of [child.stdout,child.stderr]) stream.on('data', b => { log += b; });
    const cleanup = async () => {
        child.kill();
        fake.closeAllConnections();
        fake.close();
    };
    for (let i = 0; i < 40; i++) {
        try {
            await fetch(origin + '/api/admin/session');
            return { origin, cleanup, log: () => log };
        } catch {
            if (child.exitCode !== null) break;
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }
    await cleanup();
    throw new Error(log);
}

test('admin login, single-record create, edit, delete and empty/unavailable reads', { timeout: 150000 }, async t => {
    const { origin, cleanup } = await startTest();
    t.after(cleanup);
    let cookie;
    const call = (path, method='GET', input, signed=false) => fetch(origin + path, {
        method, headers: { origin, 'content-type': 'application/json', ...(signed ? { cookie } : {}) },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    const route = '/api/save-plots';
    assert.equal((await call(route + '?adminRaw=1')).status, 401);
    let result = await call('/api/admin/login','POST',{password:'ordinary wrong test password'});
    assert.equal(result.status, 401);
    result = await call('/api/admin/login','POST',{password:'local-test-only'});
    assert.equal(result.status, 200);
    const setCookie = result.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/i);
    cookie = setCookie.split(';')[0];
    assert.equal((await (await call('/api/admin/session','GET',undefined,true)).json()).authenticated, true);
    result = await call(route + '?adminRaw=1','GET',undefined,true);
    assert.equal(result.headers.get('x-data-source'), 'supabase');
    assert.equal((await result.json()).length, 1);

    const newPlot = { ...plot, id: 72, name: 'New plot' };
    assert.equal((await call(route,'POST',[newPlot,plot],true)).status, 400);
    assert.equal(writes, 0);
    result = await call(route,'POST',newPlot,true);
    assert.equal(result.status, 201);
    assert.equal((await result.json()).plot.name, 'New plot');
    assert.equal(rows.get(71).budget, 42);
    assert.equal((await call(route,'POST',newPlot,true)).status, 409);
    result = await call(route,'PATCH',{id:72,name:'Updated'},true);
    assert.equal(result.status, 200);
    assert.equal((await result.json()).plot.name, 'Updated');
    assert.deepEqual(rows.get(72).polygonCoordinates, [[40.89, 69.32]]);
    assert.equal((await call(route,'PATCH',{id:199,name:'Missing'},true)).status, 404);
    assert.equal((await call(route,'DELETE',{id:72},true)).status, 200);
    assert.equal((await call(route,'DELETE',{id:72},true)).status, 404);
    assert.equal((await call('/api/district-profile','GET')).status, 200);
    assert.equal((await call('/api/district-profile','PATCH',{mahallas:24},true)).status, 200);
    assert.equal((await (await call('/api/district-profile')).json()).mahallas, 24);
    assert.equal((await call('/api/district-profile','PATCH',{description_ru:'Unsupported field'},true)).status, 400);
    rows.clear();
    result = await call(route);
    assert.equal(result.headers.get('x-data-source'), 'supabase');
    assert.deepEqual(await result.json(), []);
    databaseDown = true;
    assert.equal((await call(route)).headers.get('x-data-source'), 'local-fallback');
    assert.equal((await call(route + '?adminRaw=1','GET',undefined,true)).status, 503);
    databaseDown = false;

    result = await call('/api/admin/logout','POST',undefined,true);
    assert.equal(result.status, 200);
    assert.match(result.headers.get('set-cookie'), /Max-Age=0/i);
    assert.equal((await (await call('/api/admin/session')).json()).authenticated, false);

    if (process.env.ADMIN_SMOKE_BROWSER || process.env.ADMIN_SMOKE_CHROMIUM) {
        rows = new Map([[plot.id, { ...plot }]]);
        const browser = await chromium.launch({ executablePath: process.env.ADMIN_SMOKE_CHROMIUM, args: ['--no-sandbox'] });
        t.after(() => browser.close());
        const page = await browser.newPage();
        await page.route('https://**/*', route => route.abort());
        await page.goto(origin + '/admin');
        await page.getByPlaceholder('Секретный код доступа').fill('local-test-only');
        await page.locator('button[type="submit"]').click();
        const existing = page.getByRole('combobox', { name:'Объект для редактирования' });
        await existing.locator('option[value="71"]').waitFor({state:'attached'});
        await existing.selectOption('71');
        await page.getByPlaceholder('Например: Новая текстильная фабрика').fill('Browser edited');
        await page.getByRole('button',{name:'Сохранить изменения'}).click();
        await page.getByText('Данные успешно сохранены в общую базу проекта!').waitFor();
        assert.equal(rows.get(71).name, 'Browser edited');
        await page.getByPlaceholder('Например: Новая текстильная фабрика').fill('Browser created');
        await page.getByPlaceholder('4.5', { exact: true }).fill('4.5');
        await page.getByPlaceholder('https://...', { exact: true }).fill('https://example.com/new.jpg');
        await page.locator('.leaflet-container').click({ position: { x: 190, y: 290 } });
        const created = page.waitForResponse(response => response.url().endsWith('/api/save-plots') && response.request().method() === 'POST');
        await page.getByRole('button',{name:'Создать и внедрить в общую базу'}).click();
        assert.equal((await created).status(), 201);
        const newRow = [...rows.values()].find(row => row.name === 'Browser created');
        assert.equal(newRow.polygonCoordinates.length, 1);
        assert.equal(rows.get(71).name, 'Browser edited');
        await existing.selectOption(String(newRow.id));
        page.once('dialog', dialog => dialog.accept());
        const deleted = page.waitForResponse(response => response.url().endsWith('/api/save-plots') && response.request().method() === 'DELETE');
        await page.getByRole('button',{name:'Удалить объект'}).click();
        assert.equal((await deleted).status(), 200);
        assert.equal(rows.has(newRow.id), false);
        await page.getByRole('button',{name:'Выйти',exact:true}).click();
        await page.getByPlaceholder('Секретный код доступа').waitFor();
    }
});

test('public pages preserve their language and use one Latin brand', {
    timeout: 150000,
    skip: !process.env.ADMIN_SMOKE_BROWSER && !process.env.ADMIN_SMOKE_CHROMIUM,
}, async t => {
    const { origin, cleanup } = await startTest();
    t.after(cleanup);
    const browser = await chromium.launch({ executablePath: process.env.ADMIN_SMOKE_CHROMIUM, args: ['--no-sandbox'] });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('https://**/*', route => route.abort());
    const brand = 'Piskent Geo AI';
    const phrases = {
        uz: ['Investitsiya imkoniyatlari bir joyda', 'Piskent tumanining 3D xaritasi', 'Investitsiya obyektlari', 'Piskentning sanoat salohiyati', 'Ma’lumotlar bazasi vaqtincha ishlamayapti. Zaxira ma’lumotlar ko‘rsatilmoqda.'],
        ru: ['Инвестиционные возможности в одном месте', 'Трёхмерная карта Пискентского района', 'Инвестиционные объекты', 'Промышленный потенциал Пискента', 'База временно недоступна. Показаны резервные данные.'],
        en: ['Investment opportunities in one place', '3D map of Piskent district', 'Investment properties', 'Industrial potential of Piskent', 'The database is temporarily unavailable. Backup data is shown.'],
        zh: ['投资机会一站式平台', '皮斯肯特区三维地图', '投资项目', '皮斯肯特工业发展潜力', '数据库暂时不可用，当前显示备用数据。'],
    };
    try {
        for (const [lang, [tagline, imageAlt, catalog, industry, fallback]] of Object.entries(phrases)) {
            databaseDown = false;
            await page.goto(origin + '/');
            await page.getByRole('button', { name: lang, exact: true }).click();
            assert.equal(new URL(page.url()).searchParams.get('lang'), lang);
            await page.getByText(tagline, { exact: true }).waitFor();
            assert.equal(await page.title(), brand);
            assert.equal(await page.locator('html').getAttribute('lang'), lang);
            await page.getByRole('heading', { name: brand, exact: true, level: 1 }).waitFor();
            await page.getByAltText(imageAlt).waitFor();
            await page.reload();
            await page.getByText(tagline, { exact: true }).waitFor();
            await page.goto(origin + '/catalog?lang=' + lang);
            await page.getByRole('heading', { name: catalog, exact: true, level: 1 }).waitFor();
            await page.locator('header').getByText(brand, { exact: true }).waitFor();
            await page.goto(origin + '/industry?lang=' + lang);
            await page.getByRole('heading', { name: industry, exact: true, level: 1 }).waitFor();
            await page.locator('header').getByText(brand, { exact: true }).waitFor();
            databaseDown = true;
            await page.goto(origin + '/?tab=map&lang=' + lang);
            await page.getByText(fallback, { exact: true }).waitFor();
        }
    } finally {
        databaseDown = false;
    }
});
