package com.realplay.user;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JsResult;
import android.webkit.JsPromptResult;

// Real Play - User App WebView Wrapper
// Loads user-app from backend or local asset
// For production: change URL to your hosted domain (e.g., https://yourdomain.com/user/)
// For local test: http://10.0.2.2:3000/user/ (emulator) or http://YOUR_PC_IP:3000/user/

public class MainActivity extends Activity {
    private WebView webView;
    // Fixed: now supports both emulator (10.0.2.2) and real phone on same WiFi (192.168.31.221)
    // For emulator: http://10.0.2.2:3000/user/  For phone: http://192.168.31.221:3000/user/
    private static final String HOME_URL = "http://192.168.31.221:3000/user/";
    private static final String FALLBACK_URL = "http://10.0.2.2:3000/user/";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        setContentView(webView);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setDomStorageEnabled(true);
        webView.setWebChromeClient(new WebChromeClient(){
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result){
                result.confirm();
                return true;
            }
            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result){
                result.confirm();
                return true;
            }
            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result){
                result.confirm(defaultValue);
                return true;
            }
        });
        webView.setWebViewClient(new WebViewClient(){
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url){
                if(url.startsWith("upi://") || url.startsWith("tez://") || url.startsWith("phonepe://") || url.startsWith("paytmmp://")){
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        startActivity(intent);
                    } catch (Exception e) {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url.replace("tez://","upi://").replace("phonepe://","upi://").replace("paytmmp://","upi://")))); } catch(Exception ex){}
                    }
                    return true;
                }
                return false;
            }
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (failingUrl.equals(HOME_URL)) {
                    view.loadUrl(FALLBACK_URL);
                }
            }
        });
        webView.loadUrl(HOME_URL);
    }
    @Override
    public void onBackPressed(){
        if(webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}
