using System;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace MizakService.Loader
{
    public class MizakLoaderClient
    {
        private readonly HttpClient _http = new();
        private readonly string _baseUrl;
        private readonly string _username;
        private readonly string _password;
        private readonly string _hwid;

        public MizakLoaderClient(string baseUrl, string username, string password, string hwid)
        {
            _baseUrl = baseUrl.TrimEnd('/');
            _username = username;
            _password = password;
            _hwid = hwid;
        }

        private StringContent JsonBody(object payload) =>
            new(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

        public async Task<string> LoginAsync()
        {
            var res = await _http.PostAsync($"{_baseUrl}/api/loader/login",
                JsonBody(new { username = _username, password = _password, hwid = _hwid }));
            res.EnsureSuccessStatusCode();
            return await res.Content.ReadAsStringAsync();
        }

        public async Task<string> ActivateKeyAsync(string key)
        {
            var res = await _http.PostAsync($"{_baseUrl}/api/loader/activate",
                JsonBody(new { username = _username, password = _password, hwid = _hwid, key }));
            res.EnsureSuccessStatusCode();
            return await res.Content.ReadAsStringAsync();
        }

        public async Task<string> CheckLicenseAsync(int productId)
        {
            var res = await _http.PostAsync($"{_baseUrl}/api/loader/check-license",
                JsonBody(new { username = _username, password = _password, hwid = _hwid, product_id = productId }));
            res.EnsureSuccessStatusCode();
            return await res.Content.ReadAsStringAsync();
        }

        public async Task DownloadZipAsync(int productId, string filename, string outPath)
        {
            var tokRes = await _http.PostAsync($"{_baseUrl}/api/loader/request-token",
                JsonBody(new { username = _username, password = _password, hwid = _hwid, product_id = productId, filename }));
            tokRes.EnsureSuccessStatusCode();
            using var doc = JsonDocument.Parse(await tokRes.Content.ReadAsStringAsync());
            var token = doc.RootElement.GetProperty("token").GetString();

            var req = new HttpRequestMessage(HttpMethod.Get, $"{_baseUrl}/{filename}");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            req.Headers.Add("x-hwid", _hwid);

            using var dlRes = await _http.SendAsync(req);
            dlRes.EnsureSuccessStatusCode();
            await using var fs = File.Create(outPath);
            await dlRes.Content.CopyToAsync(fs);
        }
    }
}
