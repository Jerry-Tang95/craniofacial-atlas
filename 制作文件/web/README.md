# 在线加载与缓存

在 `制作文件/` 使用 Node.js 24 和锁定的 npm 依赖运行 `npm run build:site`。输入为已验收的根目录 `颌面图谱.html`。输出目录 `site/` 只包含网页、服务工作线程和公开资源。把网站放在子目录时保留网址末尾的斜杠，使用 HTTPS 或本机回环地址。双击文件的用户继续使用完整离线页。

## 为什么重开有时仍然要下载

上一个版本 `d4e370f` 在 GitHub Pages 上只提供一个 HTML，13,800,660 字节，实测 gzip 正文 9,515,877 字节，响应头为 `Cache-Control: max-age=600`。这个时间描述 HTTP 响应的保鲜期，浏览器仍可提前淘汰资源。到期后也可能只需验证版本。

同一电脑上曾观察到两种情况。Chrome 的独立磁盘配置在有效期内重开及重启能命中缓存。Playwright 临时上下文重开时重新传输了全部正文。后者不写入磁盘，Chromium 的默认内存缓存还存在单项大小限制。以当前上游实现计算，通常最高为 50 MiB 的八分之一，低于旧网页压缩后的大小。这个解释符合实测，其他浏览器和设备会有不同策略。[Playwright 浏览器上下文](https://playwright.dev/python/docs/api/class-browsercontext) · [Chromium 内存缓存实现](https://chromium.googlesource.com/chromium/src/+/main/net/disk_cache/memory/mem_backend_impl.cc)

## 首次访问

- `build.mjs` 提取原页面的模型、固定点、纹理与 CT 工作线程。图谱主体、手术逻辑、着色器、字体、界面、静态讲义和署名沿用离线页。构建产物内的 `atlasManifest.source` 是源 HTML 统一为 LF 后的 SHA-256。
- 首页在内嵌字体与主样式到达前就开始读缓存、请求三个解剖数据包并准备骨面纹理。构建限制这部分引导代码的 gzip 容量为 12 KiB。当前首页 gzip 正文和首批模型一共约 1.26 MB，构建时检查不超过 1.6 MB。实际传输受服务器压缩和响应头影响，浏览器后台版本检查另计。
- 模型传输按位置、法线、索引、切面、轮廓、阴影和体积字段编码。坐标和法线的预测值只用于压缩，剩余差异逐位保存。三角形通过已知边与相邻顶点恢复。边表限制为 512 条，没有可复用的边时直接传输索引差值。构建时逐组还原并比对全部字段。浏览器在启用预测解码时核对解码结果的 SHA-256，失败就加载该组离线原始数据块。三角形绕序、顶点数、采样密度和光照参数均保持原值。
- `texture.mjs` 用与 [texture.py](../texture.py) 对应的初始状态、正态采样和循环高斯滤波，在独立 Worker 中复现 96 × 96 × 96 骨面纹理。构建时将结果与原始纹理逐字节对照，浏览器再按摘要核验。Worker 不可用、超时或结果有差异时下载原始纹理。算法参考 [NumPy PCG64](https://numpy.org/doc/stable/reference/random/bit_generators/pcg64.html) 和 [NumPy 标准正态采样](https://github.com/numpy/numpy/blob/main/numpy/random/src/distributions/distributions.c)。
- 点击手术或外观入口后按 [groups.mjs](groups.mjs) 取用所需的数据包。只在所有依赖到齐后切换场景。CT 解码程序在打开导入器时准备好，之后由页面在本机读取用户选择的文件。不会将文件、姓名或影像参数拼入请求。

## 复用与更新

普通重开由 `sw.js` 处理站点根路径和 `index.html` 的导航。其他网址、链接、文件句柄、Blob、影像和照片均不在导航处理范围中。脚本与页面共用按站点路径隔离的公开资源缓存。默认使用 Cache Storage。首次打开空缓存时，`storage.mjs` 会写入一个临时标记，立即读回并删除。在 Windows WebKit 的某些持久配置里，写入操作显示成功，读回却不存在。仅在这种情况下，页面和服务工作线程才改用本站的 IndexedDB 保存经校验的网页和公开数据。浏览器明确禁止存储时，仍允许在线使用。模型文件名含内容摘要，修改讲义时可复用模型。首次打开某项功能仍可能需要联网。

浏览器还可以保存三组已核验的首屏解码结果，共约 3.20 MB。它们只存在于本站的本地缓存中，存储键使用 `prepared/` 前缀，不会向服务器请求这个路径。下次打开先比对长度和 SHA-256，通过后恢复原始类型的顶点、面、轮廓与顶点阴影。损坏或缺失时从压缩包重建，无法写入缓存时仍可完成本次加载。

在「使用说明」中，`offline.js` 检查当前版本的入口与所有公开数据块。「缓存全部演示」只取未缓存的公开资源，同一时间最多下载两个文件。首次访问后一般还需约 2.44 MB。关闭说明或点暂停会停止当前请求，再次开始时按完整数据包续传。完成后再次核验缓存，空间不足或网络错误可以重试。在线与断网都可在说明里查看当前状态。

浏览器在后台检查小型服务工作线程。新版本安装时先核验网页与核心资源，再把新入口写入缓存。失败时继续使用上一个已安装版本。升级不会主动刷新正在演示的页面。所需数据尚未缓存时会显示重试或取消，启动失败仍可查看讲义。存储空间不足或隐私设置禁止持久化时可在线使用，无法保证重开免下载。[服务工作线程生命周期](https://web.dev/articles/service-worker-lifecycle) · [Cache Storage](https://web.dev/learn/pwa/caching)

## 验证

从 `制作文件/` 执行以下检查。站点测速不使用路由拦截，也不回放本地响应。时间从导航开始到首次提交 WebGL 三维绘制，另记首次内容显示和随后两次动画帧回调时间。首次绘制提交与显示器呈现之间还可能存在差异。

```powershell
npm test
npm run build:site
python cachecheck.py
python cachecheck.py --persistent chrome
python cachecheck.py --persistent msedge
python cachecheck.py --persistent firefox
python cachecheck.py --persistent webkit
$url = 'https://jerry-tang95.github.io/craniofacial-atlas/'
python speedcheck.py $url --repeat 3 --require-cache
python speedcheck.py $url --disk --offline --require-cache
python comparecheck.py --before '../颌面图谱.html' --site $url --repeat 1 --gpu
```

`cachecheck.py` 使用本机临时 HTTP 服务，模拟缺失、等长损坏、取消、断网重建、窄屏触控、暂停续传、整站离线演示、未完成的部署和替换版本。加 `--persistent` 后使用独立临时配置，缓存全部演示，重启浏览器后关闭测试服务器，再验证打开新标签和浏览器重启。使用 Firefox 与 WebKit 选项须已安装对应的 Playwright 浏览器。Windows WebKit 自动化测试不能等同于真机 Safari 验证。

功能与影像回归脚本的 `--site` 会限制网络请求，使用公开或合成测试数据。不能将这些功能脚本的首绘数值代替独立测速。
