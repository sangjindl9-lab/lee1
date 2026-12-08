package kr.eumsoft.viewer;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 화면(JS)이 "핵심 동작을 해냈다"고 알려 주면 구글 플레이 인앱 리뷰를 부른다. */
@CapacitorPlugin(name = "EumReview")
public class EumReviewPlugin extends Plugin {

    @PluginMethod
    public void success(PluginCall call) {
        InAppReview.success(getActivity());
        call.resolve();
    }
}
