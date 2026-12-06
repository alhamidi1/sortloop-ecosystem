package app.sortloop.sortloop_mobile

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import androidx.core.content.FileProvider
import io.flutter.FlutterInjector
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.nio.FloatBuffer

class MainActivity : FlutterActivity() {
    private val onnxChannelName = "sortloop/onnx"
    private val mediaChannelName = "sortloop/media"
    private val oauthChannelName = "sortloop/oauth"

    private var ortEnv: OrtEnvironment? = null
    private var ortSession: OrtSession? = null

    private var pendingMediaResult: MethodChannel.Result? = null
    private var pendingCameraFile: File? = null
    private var oauthChannel: MethodChannel? = null

    companion object {
        private const val REQ_GALLERY = 9101
        private const val REQ_CAMERA = 9102
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, onnxChannelName)
            .setMethodCallHandler { call, result ->
                if (call.method == "runInference") {
                    try {
                        val assetPath = call.argument<String>("assetPath") ?: "assets/model/sortloop.onnx"
                        val rawArg = call.argument<Any>("input")
                        val floatArray: FloatArray? = when (rawArg) {
                            is FloatArray -> rawArg
                            is DoubleArray -> FloatArray(rawArg.size) { rawArg[it].toFloat() }
                            is List<*> -> FloatArray(rawArg.size) { (rawArg[it] as Number).toFloat() }
                            else -> null
                        }
                        val shapeList = call.argument<List<Int>>("shape") ?: listOf(1, 3, 224, 224)

                        if (floatArray == null) {
                            result.error("INVALID_INPUT", "Missing tensor input buffer", null)
                            return@setMethodCallHandler
                        }

                        val floatBuf = FloatBuffer.wrap(floatArray)

                        val env = ortEnv ?: OrtEnvironment.getEnvironment().also { ortEnv = it }
                        val session = ortSession ?: loadSessionFromAsset(env, assetPath).also { ortSession = it }

                        val inputName = session.inputNames.firstOrNull() ?: "input"
                        val shape = shapeList.map { it.toLong() }.toLongArray()

                        val tensor = OnnxTensor.createTensor(env, floatBuf, shape)
                        tensor.use { t ->
                            val outputs = session.run(mapOf(inputName to t))
                            outputs.use { res ->
                                val raw = res[0].value
                                val logits = extractLogits(raw)
                                result.success(logits)
                            }
                        }
                    } catch (e: Exception) {
                        result.error("ONNX_ERROR", e.message ?: "ONNX inference failed", null)
                    }
                } else {
                    result.notImplemented()
                }
            }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, mediaChannelName)
            .setMethodCallHandler { call, result ->
                if (pendingMediaResult != null) {
                    result.error("BUSY", "Another media request is active", null)
                    return@setMethodCallHandler
                }
                when (call.method) {
                    "pickFromGallery" -> {
                        pendingMediaResult = result
                        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                            type = "image/*"
                            addCategory(Intent.CATEGORY_OPENABLE)
                        }
                        @Suppress("DEPRECATION")
                        startActivityForResult(Intent.createChooser(intent, "Select waste photo"), REQ_GALLERY)
                    }
                    "captureFromCamera" -> {
                        pendingMediaResult = result
                        val tempFile = File(cacheDir, "sortloop_capture_${System.currentTimeMillis()}.jpg")
                        pendingCameraFile = tempFile
                        val uri = FileProvider.getUriForFile(
                            this,
                            "${applicationContext.packageName}.fileprovider",
                            tempFile
                        )
                        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                            putExtra(MediaStore.EXTRA_OUTPUT, uri)
                            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                        }
                        @Suppress("DEPRECATION")
                        startActivityForResult(intent, REQ_CAMERA)
                    }
                    else -> result.notImplemented()
                }
            }

        oauthChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, oauthChannelName)
    }

    private fun loadSessionFromAsset(env: OrtEnvironment, assetPath: String): OrtSession {
        val lookupKey = FlutterInjector.instance().flutterLoader().getLookupKeyForAsset(assetPath)
        val modelBytes = assets.open(lookupKey).use { it.readBytes() }
        return env.createSession(modelBytes, OrtSession.SessionOptions())
    }

    private fun extractLogits(raw: Any?): List<Double> {
        if (raw is Array<*> && raw.isNotEmpty()) {
            val row = raw[0]
            if (row is FloatArray) {
                return row.map { it.toDouble() }
            }
            if (row is DoubleArray) {
                return row.toList()
            }
        }
        if (raw is FloatArray) {
            return raw.map { it.toDouble() }
        }
        throw IllegalStateException("Unexpected ONNX output tensor type: ${raw?.javaClass?.name}")
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val callback = pendingMediaResult ?: return
        pendingMediaResult = null

        if (resultCode != Activity.RESULT_OK) {
            callback.success(null)
            return
        }

        try {
            when (requestCode) {
                REQ_GALLERY -> {
                    val uri: Uri? = data?.data
                    if (uri == null) {
                        callback.success(null)
                        return
                    }
                    val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    callback.success(bytes)
                }
                REQ_CAMERA -> {
                    val file = pendingCameraFile
                    pendingCameraFile = null
                    if (file != null && file.exists()) {
                        callback.success(file.readBytes())
                    } else {
                        callback.success(null)
                    }
                }
                else -> callback.success(null)
            }
        } catch (e: Exception) {
            callback.error("MEDIA_ERROR", e.message, null)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val uri = intent.data?.toString()
        if (uri != null && uri.startsWith("app.sortloop.sortloopmobile://")) {
            oauthChannel?.invokeMethod("onOAuthCallback", uri)
        }
    }
}
