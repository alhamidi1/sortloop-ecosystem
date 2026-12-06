import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';
import '../config/app_config.dart';
import '../models/intake_models.dart';

class AuthSession {
  const AuthSession({
    required this.accessToken,
    required this.userId,
    required this.email,
  });

  final String accessToken;
  final String userId;
  final String email;
}

class SupabaseService {
  SupabaseService({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;
  static const MethodChannel _oauthChannel = MethodChannel('sortloop/oauth');

  AuthSession? _session;
  AuthSession? get currentSession => _session;

  void Function(AuthSession?)? onSessionChanged;

  void initOAuthListener() {
    _oauthChannel.setMethodCallHandler((call) async {
      if (call.method == 'onOAuthCallback' && call.arguments is String) {
        await handleOAuthRedirectUri(Uri.parse(call.arguments as String));
      }
    });
  }

  Map<String, String> _headers({bool withAuth = false, String? contentType}) {
    final map = <String, String>{
      'apikey': AppConfig.supabaseAnonKey,
    };
    if (contentType != null) {
      map['Content-Type'] = contentType;
    }
    if (withAuth && _session != null) {
      map['Authorization'] = 'Bearer ${_session!.accessToken}';
    } else if (!withAuth) {
      map['Authorization'] = 'Bearer ${AppConfig.supabaseAnonKey}';
    }
    return map;
  }

  Future<AuthSession> signInWithPassword(String email, String password) async {
    final uri = Uri.parse(
      '${AppConfig.supabaseUrl}/auth/v1/token?grant_type=password',
    );
    final res = await _client.post(
      uri,
      headers: _headers(contentType: 'application/json'),
      body: jsonEncode({'email': email.trim(), 'password': password}),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      throw Exception(
        body['error_description'] ?? body['msg'] ?? 'Sign in failed (${res.statusCode}).',
      );
    }
    final user = (body['user'] as Map<String, dynamic>?) ?? {};
    final session = AuthSession(
      accessToken: body['access_token'].toString(),
      userId: user['id']?.toString() ?? '',
      email: user['email']?.toString() ?? email.trim(),
    );
    _session = session;
    onSessionChanged?.call(session);
    return session;
  }

  Future<String?> signUpWithEmail(String email, String password) async {
    final uri = Uri.parse('${AppConfig.supabaseUrl}/auth/v1/signup');
    final res = await _client.post(
      uri,
      headers: _headers(contentType: 'application/json'),
      body: jsonEncode({'email': email.trim(), 'password': password}),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      throw Exception(body['msg'] ?? body['error_description'] ?? 'Sign up failed.');
    }
    if (body['access_token'] != null) {
      final user = (body['user'] as Map<String, dynamic>?) ?? {};
      final session = AuthSession(
        accessToken: body['access_token'].toString(),
        userId: user['id']?.toString() ?? '',
        email: user['email']?.toString() ?? email.trim(),
      );
      _session = session;
      onSessionChanged?.call(session);
      return null;
    }
    return 'Account created! Verify your email before signing in, or use the Demo Reviewer Account.';
  }

  Future<void> signInWithGoogle() async {
    final redirect = Uri.encodeComponent(AppConfig.oauthRedirectUrl);
    final authUrl = Uri.parse(
      '${AppConfig.supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=$redirect',
    );
    final launched = await launchUrl(
      authUrl,
      mode: LaunchMode.externalApplication,
    );
    if (!launched) {
      throw Exception('Could not launch browser for Google OAuth.');
    }
  }

  Future<void> handleOAuthRedirectUri(Uri uri) async {
    final fragmentParams = Uri.splitQueryString(uri.fragment);
    final accessToken =
        fragmentParams['access_token'] ?? uri.queryParameters['access_token'];
    if (accessToken == null || accessToken.isEmpty) {
      return;
    }
    final userRes = await _client.get(
      Uri.parse('${AppConfig.supabaseUrl}/auth/v1/user'),
      headers: {
        'apikey': AppConfig.supabaseAnonKey,
        'Authorization': 'Bearer $accessToken',
      },
    );
    if (userRes.statusCode < 400) {
      final user = jsonDecode(userRes.body) as Map<String, dynamic>;
      final session = AuthSession(
        accessToken: accessToken,
        userId: user['id']?.toString() ?? '',
        email: user['email']?.toString() ?? 'Google Collector',
      );
      _session = session;
      onSessionChanged?.call(session);
    }
  }

  void signOut() {
    _session = null;
    onSessionChanged?.call(null);
  }

  Future<List<MrfStation>> fetchStations() async {
    final uri = Uri.parse(
      '${AppConfig.supabaseUrl}/rest/v1/stations?select=*&order=name.asc',
    );
    final res = await _client.get(uri, headers: _headers(withAuth: true));
    if (res.statusCode >= 400) {
      throw Exception('Failed to load stations (${res.statusCode}).');
    }
    final list = jsonDecode(res.body) as List<dynamic>;
    return list
        .map((e) => MrfStation.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<List<IntakeLogItem>> fetchIntakeLogs() async {
    final uri = Uri.parse(
      '${AppConfig.supabaseUrl}/rest/v1/intake_logs?select=*,stations(name,district)&order=created_at.desc&limit=50',
    );
    final res = await _client.get(uri, headers: _headers(withAuth: true));
    if (res.statusCode >= 400) {
      throw Exception('Failed to load intake logs (${res.statusCode}).');
    }
    final list = jsonDecode(res.body) as List<dynamic>;
    return list
        .map((e) => IntakeLogItem.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<String> uploadWasteImage(Uint8List bytes, String fileName) async {
    final safe = fileName.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    final objectPath = 'mobile/${DateTime.now().millisecondsSinceEpoch}-$safe';
    final uri = Uri.parse(
      '${AppConfig.supabaseUrl}/storage/v1/object/waste-images/$objectPath',
    );
    final res = await _client.post(
      uri,
      headers: _headers(withAuth: true, contentType: 'image/jpeg'),
      body: bytes,
    );
    if (res.statusCode >= 400) {
      throw Exception('Image upload failed (${res.statusCode}): ${res.body}');
    }
    return '${AppConfig.supabaseUrl}/storage/v1/object/public/waste-images/$objectPath';
  }

  Future<AiAdvisorResult> fetchAiAdvisor({
    required String materialClass,
    required double confidence,
    required double weightKg,
    required String stationName,
    String? notes,
  }) async {
    final uri = Uri.parse('${AppConfig.supabaseUrl}/functions/v1/ai-advisor');
    final res = await _client.post(
      uri,
      headers: _headers(withAuth: true, contentType: 'application/json'),
      body: jsonEncode({
        'material_class': materialClass,
        'confidence': confidence,
        'weight_kg': weightKg,
        'station_name': stationName,
        'notes': notes ?? 'Captured from SortLoop Android mobile collector',
      }),
    );
    if (res.statusCode >= 400) {
      throw Exception('AI advisor failed (${res.statusCode}).');
    }
    final json = jsonDecode(res.body) as Map<String, dynamic>;
    return AiAdvisorResult.fromJson(json, materialClass);
  }

  Future<IntakeLogItem> submitIntakeLog({
    required String? imageUrl,
    required String predictedClass,
    required double confidence,
    required double weightKg,
    required String stationId,
    Map<String, double>? classProbabilities,
    String? aiAdviceSummary,
  }) async {
    final session = _session;
    if (session == null) {
      throw StateError('Must be signed in to submit intake logs.');
    }
    final uri = Uri.parse('${AppConfig.supabaseUrl}/rest/v1/intake_logs');
    final headers = _headers(withAuth: true, contentType: 'application/json')
      ..['Prefer'] = 'return=representation';

    final res = await _client.post(
      uri,
      headers: headers,
      body: jsonEncode({
        'image_url': imageUrl,
        'predicted_class': predictedClass,
        'confidence': confidence,
        'class_probabilities': classProbabilities,
        'model_used': AppConfig.modelName,
        'weight_kg': weightKg,
        'station_id': stationId,
        'collector_id': session.userId,
        'status': 'pending',
        'ai_advice_summary': aiAdviceSummary,
      }),
    );
    if (res.statusCode >= 400) {
      throw Exception('Failed to submit intake (${res.statusCode}): ${res.body}');
    }
    final list = jsonDecode(res.body) as List<dynamic>;
    return IntakeLogItem.fromJson(list.first as Map<String, dynamic>);
  }
}
