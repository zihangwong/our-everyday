# 两人份的日常

一个只属于两个人的私人回忆簿：记录每次约会的照片、视频、地点和故事，给对方写信，规划下一次见面。整个网站只有一个 HTML 文件，用 GitHub Pages 免费托管；照片和文字存在你们自己的 Supabase 里，只有你们两个人能看到。

## 功能

- **首页**：在一起的天数、纪念日，把两颗心合在一起的小互动
- **回忆簿**：每一天一页，照片 / 视频各自配一句说明，还有当天的故事、心情和地点
- **照片库**：3D 漫游、环形展览和完整照片墙三种看法
- **时间线 / 足迹**：按时间和地点回看；同一个地方的不同写法会合在一起，点地名就能看在那里的所有回忆
- **足迹地图**：去过的地方用照片标在地图上；AI 会认出简称和小名，认错了可以自己挪
- **写给彼此**：两个人互相写信，署名由登录身份决定；纸上写的信可以拍下来，认成文字，原件一起保存
- **下一次见面**：把约会做成提案发给对方
- **新内容提示**：对方写了新回忆或新信，首页和底栏会提示
- **装到手机桌面**：有自己的图标，全屏打开；没有网络时也能看这台设备上的内容
- **自动填日期**：选照片后，按拍摄日期填好
- **最近删除**：删掉的回忆、信和照片保留 30 天，两个人都能恢复
- **省空间**：照片上传前缩到适合手机和冲印的大小；设置里能看用了多少空间，清理没用的文件
- **备份提醒**：每个月提醒存一份包含照片的备份
- **背景音乐**：贴上 Spotify 歌曲或歌单链接
- **云同步**：两台手机共用同一份内容；照片存在私有存储桶，只有两位成员能读

名字、相识日期、在一起的日期都在网站「设置」里填写，代码里不需要改。

## 部署你们自己的一份

你需要：一个 GitHub 账号、一个免费的 Supabase 账号、大约 30 分钟。

### 1. Fork 这个仓库

点右上角 **Fork**。之后所有改动都在你自己的副本里进行。

### 2. 创建 Supabase 项目和数据表

1. 在 [Supabase Dashboard](https://supabase.com/dashboard) 新建一个免费项目，区域选离你们近的。
2. 打开 **SQL Editor**，依次把下面四个文件的全部内容各运行一次：
   1. [`supabase/schema.sql`](supabase/schema.sql)：空间、成员、内容表和私有照片桶
   2. [`supabase/email-entry.sql`](supabase/email-entry.sql)：邮箱入口名单
   3. [`supabase/letter-authorship.sql`](supabase/letter-authorship.sql)：书信署名
   4. [`supabase/media-cleanup.sql`](supabase/media-cleanup.sql)：允许清理没用的照片文件
3. 在 **Settings → API Keys** 记下 **Project URL** 和 **publishable key**（`sb_publishable_` 开头，或旧版 anon key）。**不要**用 secret / service_role key。

### 3. 部署邮箱入口函数

伴侣用邮箱直接进入网站，靠的是 `email-entry` 这个函数。在电脑上装好 Node.js 后，于仓库目录运行：

```bash
npx supabase login
```

```bash
npx supabase functions deploy email-entry --project-ref 你的项目ID --no-verify-jwt
```

```bash
npx supabase secrets set --project-ref 你的项目ID EMAIL_ENTRY_ORIGINS=https://你的GitHub用户名.github.io
```

项目 ID 就是 Project URL 里 `https://` 和 `.supabase.co` 中间那一段。`EMAIL_ENTRY_ORIGINS` 只写协议和域名，不带路径；有多个网址时用英文逗号隔开。

### 4. 填入你的项目地址

打开 [`maincode`](maincode)，找到这一行，换成你自己的 Project URL 和 publishable key：

```js
var PUBLIC_DIARY_CONFIG={"url": "https://你的项目ID.supabase.co", "key": "sb_publishable_..."};
```

然后生成 `index.html`（网站实际发布的文件）并提交：

```bash
npm run build
```

不想装 Node.js 的话，也可以在 GitHub 网页上把 `maincode` 和 `index.html` 里的这一行都改掉，两个文件内容保持一致即可。

### 5. 打开 GitHub Pages

仓库 **Settings → Pages**，Source 选 **Deploy from a branch**，分支选 `main`、目录 `/ (root)`，保存。一两分钟后网站会出现在 `https://你的GitHub用户名.github.io/仓库名/`。

### 6. 建立你们的两人空间

1. Supabase **Authentication → Users → Add user**，用你的邮箱和一个密码新建账号，勾选自动确认。
2. 在 SQL Editor 运行下面的语句，为这个账号建立空间（把邮箱换成你的）。它会返回一个 `diary_id`，复制下来：

   ```sql
   with owner as (select id from auth.users where email = 'you@example.com'),
   d as (insert into public.diaries(owner_id) select id from owner returning id),
   m as (insert into public.diary_members select d.id, owner.id from d, owner returning diary_id)
   insert into public.diary_state(diary_id) select diary_id from m returning diary_id;
   ```

3. 把你们两个人的邮箱加进入口名单（换成真实邮箱和上一步的 `diary_id`）：

   ```sql
   insert into public.email_entry_allowlist(email, diary_id, enabled) values
     ('you@example.com',     '上一步的 diary_id', true),
     ('partner@example.com', '上一步的 diary_id', true);
   ```

4. 打开网站，输入邮箱就能进入。第一次进去后，在「设置」里填上两个人的称呼和日期。

> 邮箱入口不验证邮箱所有权：知道名单里的邮箱就能进入。请只把网址告诉对方，名单只放你们两个人的邮箱。真实邮箱只写在 Supabase 里，**不要**提交到仓库。

### 可选：让 AI 帮忙认地点、找地图位置和手写信

「1u」「1U」这种大小写、空格的差别，网站自己会合并；「1U」和「1 Utama」这种简称，网站会问你们一次。连字母都不一样的名字（比如「谷中城」和「Mid Valley」）可以请 Gemini 帮忙猜，免费额度就够用。手写信拍照后，也是由它把字打出来，你们检查过再寄出。不设置也不影响其他功能。

1. 在 [Google AI Studio](https://aistudio.google.com/apikey) 建一个免费的 API key。
2. 部署函数：

   ```bash
   npx supabase functions deploy place-names --project-ref 你的项目ID --no-verify-jwt
   ```

3. 在 Supabase 后台 **Edge Functions → Secrets** 新增 `GEMINI_API_KEY`，把 key 贴进去。**不要**写进网页或提交到仓库。

只有登录过的空间成员能用。认地点时，送给 Google 的只有地点名字；找地图位置时，还有你们填的「平时在哪一带」和「平时怎么出门」，认出的公开地点名称和大概方位会再发给 [Photon](https://photon.komoot.io/)（OpenStreetMap 数据）查坐标，家和宿舍不会拿去查；认手写信时，只有那封信的照片，而且每次都要自己点「用 AI 认字」才会送出。日期、故事、其他照片和账号都不会送出。请注意 Gemini 免费版会用收到的内容改进它的产品。地点要你们点「是」才会合并。

以前部署过的话，要用手写信，请重新部署 `place-names`，并把 `supabase/letter-authorship.sql` 再运行一次（一封信从 500 字放宽到 2000 字）。要用足迹地图的 AI 找位置，也请重新部署 `place-names`；不部署也能自己在地图上放。

地图底图来自 [OpenFreeMap](https://openfreemap.org/)，免费、不用 key。打开足迹时，浏览器会向它要你们正在看的那一带的地图，不会送出回忆和照片。Photon 是免费的公共服务，每个地点只查一次，结果存在你们自己的空间里，请不要拿来大量查询。默认模型是 `gemini-3.5-flash-lite`，想换的话再加一个 `GEMINI_MODEL`。

更详细的说明（权限设计、旧数据导入、照片与视频限制、备份）见 [SUPABASE_SETUP.md](SUPABASE_SETUP.md)。

## 开发

```bash
npm install
```

```bash
npm test
```

```bash
npm start
```

只改 `maincode`，再用 `npm run build` 生成 `index.html`；CI 会检查两者一致并跑全部测试。设计准则见 [DESIGN.md](DESIGN.md)。

## 限制

- Supabase 免费版有存储和流量上限，单个照片 / 视频不超过 50 MB，也没有自动备份，请按提醒定期导出。网站不保存照片原图，原图请留在手机相册。
- 免费项目约一周没人用会被自动暂停，网站会显示 Failed to fetch。仓库里的 `Keep Supabase awake` 工作流每周一、周四自动访问一次，防止暂停；它直接读取 `index.html` 里的项目地址，Fork 后不用另外配置。若已被暂停，到 Supabase 后台点恢复即可。
- 每台设备的本机副本按网址分开保存；换网址后需要重新登录，从云端载入内容。iPhone 上装到桌面的版本和 Safari 也是分开的，第一次打开要再登录一次。
- 新内容提示要打开网站才看得到，不是手机推送。
- 两台设备同时修改时会自动合并；只有两个人改了同一条回忆的同一段文字，才会请后同步的人选一个。
