package com.realplay.admin;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.JsResult;
import android.webkit.JsPromptResult;

// Real Play - Admin App WebView Wrapper
// Package: com.realplay.admin (separate from user app)
// Controls everything in user app via same backend

public class AdminActivity extends Activity {
    private WebView webView;
    private static final String ADMIN_URL = "http://192.168.31.221:3000/admin/";
    private static final String FALLBACK_URL = "http://10.0.2.2:3000/admin/";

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
        webView.setWebChromeClient(new WebChromeClient(){
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result){ result.confirm(); return true; }
            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result){ result.confirm(); return true; }
            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result){ result.confirm(defaultValue); return true; }
        });
        webView.setWebViewClient(new WebViewClient(){
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (failingUrl.equals(ADMIN_URL)) {
                    view.loadUrl(FALLBACK_URL);
                }
            }
        });
        webView.loadUrl(ADMIN_URL);
    }
    @Override
    public void onBackPressed(){
        if(webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}
