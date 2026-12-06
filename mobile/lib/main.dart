import 'package:flutter/material.dart';
import 'screens/auth_screen.dart';
import 'screens/collector_home_screen.dart';
import 'services/onnx_classifier_service.dart';
import 'services/supabase_service.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const SortLoopApp());
}

class SortLoopApp extends StatefulWidget {
  const SortLoopApp({super.key});

  @override
  State<SortLoopApp> createState() => _SortLoopAppState();
}

class _SortLoopAppState extends State<SortLoopApp> {
  final SupabaseService _supabase = SupabaseService();
  final OnnxClassifierService _classifier = OnnxClassifierService();
  AuthSession? _session;

  @override
  void initState() {
    super.initState();
    _supabase.onSessionChanged = (session) {
      if (mounted) {
        setState(() => _session = session);
      }
    };
    _supabase.initOAuthListener();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SortLoop Collector',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF174F46),
          surface: const Color(0xFFF3F6F3),
        ),
      ),
      home: _session == null
          ? AuthScreen(supabase: _supabase)
          : CollectorHomeScreen(
              supabase: _supabase,
              classifier: _classifier,
            ),
    );
  }
}
