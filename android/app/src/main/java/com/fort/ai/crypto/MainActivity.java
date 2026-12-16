package com.fort.ai.crypto;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KeepAlivePlugin.class);
        registerPlugin(SignalListenerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
