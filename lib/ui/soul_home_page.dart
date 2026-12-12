import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'dart:async';
// ignore: deprecated_member_use, avoid_web_libraries_in_flutter
import 'dart:html' as html if (dart.library.io) 'dart:io';

import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import '../theme/app_colors.dart';
import '../services/soul_service.dart';
import '../services/storage_service.dart';
import '../utils/reward_calculator.dart';
import '../utils/formatters.dart';
import '../utils/url_utils.dart';
import '../utils/constants.dart';
import '../widgets/soul_cards_list.dart';
import '../widgets/shimmer_placeholder_list.dart';
import '../widgets/soul_top_bar.dart';
import '../widgets/soul_controls.dart';

class SoulHomePage extends StatefulWidget {
  const SoulHomePage({super.key});

  @override
  State<SoulHomePage> createState() => _SoulHomePageState();
}

class _SoulHomePageState extends State<SoulHomePage> {
  final TextEditingController _controller = TextEditingController(
    text: AppConstants.defaultSoulId,
  );
  final FocusNode _soulIdFocusNode = FocusNode();
  Map<String, dynamic>? soulData;
  Map<String, String>? futureRewards;
  bool loading = false;
  double? _wbtPrice;
  final SoulService _soulService = SoulService();
  Timer? _countdownTimer;
  Duration? _timeLeft;
  DateTime? _lastUpdatedAt;
  String? _lastError;
  int _loadRequest = 0;
  String? _loadedSoulId;
  List<String> _watchlist = const [];
  String? _draggingWatchId;
  int? _lastWatchHoverTargetIndex;
  bool _watchlistOrderDirty = false;
  List<String> _tileOrder = List<String>.from(SoulCardsList.defaultTileOrder);

  @override
  void initState() {
    super.initState();
    loadWatchlist();
    loadTileOrder();

    if (kIsWeb) {
      final uri = Uri.base;
      final soulIdParam = uri.queryParameters['soulid'];
      if (soulIdParam != null && soulIdParam.isNotEmpty) {
        _controller.text = soulIdParam;
        fetchSoulData(soulIdParam);
        saveSoulId(soulIdParam);
        return;
      }
    }

    loadSavedSoulId();
  }

  void startCountdown(String? isoDate) {
    _countdownTimer?.cancel();
    _timeLeft = null;
    if (isoDate == null) return;

    final target = DateTime.tryParse(isoDate)?.toUtc();
    if (target == null) return;

    void tick() {
      final now = DateTime.now().toUtc();
      final diff = target.difference(now);

      if (diff.isNegative) {
        _countdownTimer?.cancel();
        setState(() => _timeLeft = Duration.zero);
      } else {
        setState(() => _timeLeft = diff);
      }
    }

    tick();
    if (_timeLeft != Duration.zero) {
      _countdownTimer = Timer.periodic(
        const Duration(seconds: 1),
        (_) => tick(),
      );
    }
  }

  Future<double?> _fetchClaimedTotal(String soulId) async {
    final uri = Uri.https('wbtsoulstats.pages.dev', '/api/soul-claimed', {
      'soulId': BigInt.parse(soulId).toString(),
    });
    try {
      final response = await http.get(uri).timeout(const Duration(seconds: 9));
      if (response.statusCode != 200) return null;
      final data = jsonDecode(response.body) as Map<String, dynamic>;
      return (data['claimed'] as num?)?.toDouble();
    } catch (_) {
      return null;
    }
  }

  Future<void> fetchSoulData(String soulId) async {
    final request = ++_loadRequest;
    setState(() {
      loading = true;
      _lastError = null;
      if (_loadedSoulId != soulId) {
        soulData = null;
        futureRewards = null;
        _lastUpdatedAt = null;
        _countdownTimer?.cancel();
        _timeLeft = null;
      }
    });
    final client = http.Client();
    try {
      final data = await _soulService.fetchSoul(soulId, client);
      if (!mounted || request != _loadRequest) return;
      if (data == null) throw Exception('Soul #$soulId was not found');
      soulData = data;
      _loadedSoulId = soulId;
      startCountdown(soulData!['nextRewardStartAt']);
      setState(() {
        final holdAmount =
            double.tryParse(soulData!['holdAmount'].toString()) ?? 0.0;
        final availableAmount =
            double.tryParse(soulData!['rewardAvailableAmount'].toString()) ??
            0.0;
        final forecastBase = holdAmount + availableAmount;
        final rewardPercent =
            double.tryParse(soulData!['rewardPercent'].toString()) ?? 0.0;
        futureRewards = {
          'In 3 months':
              "${Formatters.formatTokens(RewardCalculator.calculateFuture(currentAmount: forecastBase, rewardPercent: rewardPercent, months: 3))} WBT",
          'In 6 months':
              "${Formatters.formatTokens(RewardCalculator.calculateFuture(currentAmount: forecastBase, rewardPercent: rewardPercent, months: 6))} WBT",
          'In 1 year':
              "${Formatters.formatTokens(RewardCalculator.calculateFuture(currentAmount: forecastBase, rewardPercent: rewardPercent, months: 12))} WBT",
        };
        _lastUpdatedAt = DateTime.tryParse(
          data['updatedAt'] as String,
        )?.toLocal();
        _lastError = null;
        loading = false;
      });
      final claimed = await _fetchClaimedTotal(soulId);
      if (!mounted || request != _loadRequest || claimed == null) return;
      setState(() => data['rewardClaimedAmount'] = claimed);
    } catch (e) {
      if (!mounted || request != _loadRequest) return;
      setState(() {
        _lastError = e.toString();
        loading = false;
      });
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('❌ Error loading data: $e')));
      }
    } finally {
      client.close();
    }
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    _controller.dispose();
    _soulIdFocusNode.dispose();
    super.dispose();
  }

  Future<void> saveSoulId(String soulId) async {
    try {
      await StorageService.setString(AppConstants.savedSoulIdKey, soulId);
    } catch (_) {
      // Silently handle storage errors
    }
  }

  Future<void> loadSavedSoulId() async {
    try {
      final savedId =
          await StorageService.getString(AppConstants.savedSoulIdKey) ??
          AppConstants.defaultSoulId;
      _controller.text = savedId;
      fetchSoulData(savedId);
      _updateUrl(savedId);
    } catch (_) {
      _controller.text = AppConstants.defaultSoulId;
      fetchSoulData(AppConstants.defaultSoulId);
    }
  }

  Future<void> loadWatchlist() async {
    try {
      final ids =
          await StorageService.getStringList(
            AppConstants.watchlistSoulIdsKey,
          ) ??
          <String>[];
      if (!mounted) return;
      setState(
        () => _watchlist = ids.where((id) => id.trim().isNotEmpty).toList(),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() => _watchlist = const []);
    }
  }

  Future<void> loadTileOrder() async {
    try {
      final stored =
          await StorageService.getStringList(AppConstants.tileOrderKey) ??
          SoulCardsList.defaultTileOrder;
      final sanitized = <String>[
        ...stored.where(SoulCardsList.defaultTileOrder.contains),
        ...SoulCardsList.defaultTileOrder.where((k) => !stored.contains(k)),
      ];
      if (!mounted) return;
      setState(() => _tileOrder = sanitized);
    } catch (_) {
      if (!mounted) return;
      setState(
        () => _tileOrder = List<String>.from(SoulCardsList.defaultTileOrder),
      );
    }
  }

  Future<void> _persistTileOrder() async {
    await StorageService.setStringList(AppConstants.tileOrderKey, _tileOrder);
  }

  Future<void> _persistWatchlist() async {
    await StorageService.setStringList(
      AppConstants.watchlistSoulIdsKey,
      _watchlist,
    );
  }

  Future<void> addCurrentToWatchlist() async {
    final soulId = _controller.text.trim();
    if (soulId.isEmpty) return;
    if (_watchlist.contains(soulId)) return;
    setState(() => _watchlist = [soulId, ..._watchlist]);
    await _persistWatchlist();
  }

  Future<void> removeFromWatchlist(String soulId) async {
    setState(
      () => _watchlist = _watchlist.where((id) => id != soulId).toList(),
    );
    await _persistWatchlist();
  }

  void _previewReorderWatchlist(String fromId, int insertionIndex) {
    final fromIndex = _watchlist.indexOf(fromId);
    if (fromIndex < 0) return;
    if (insertionIndex < 0 || insertionIndex > _watchlist.length) return;

    var targetIndex = insertionIndex;
    if (targetIndex > fromIndex) {
      targetIndex -= 1;
    }
    if (targetIndex == fromIndex) return;
    if (_lastWatchHoverTargetIndex == targetIndex) return;

    setState(() {
      final updated = List<String>.from(_watchlist);
      final item = updated.removeAt(fromIndex);
      updated.insert(targetIndex, item);
      _watchlist = updated;
      _lastWatchHoverTargetIndex = targetIndex;
      _watchlistOrderDirty = true;
    });
  }

  Widget _buildWatchDropZone(int insertionIndex) {
    return DragTarget<String>(
      key: ValueKey('watch-gap-$insertionIndex'),
      onWillAcceptWithDetails: (details) => _draggingWatchId != null,
      onMove: (details) =>
          _previewReorderWatchlist(details.data, insertionIndex),
      builder: (context, candidateData, rejectedData) {
        return SizedBox(width: _draggingWatchId != null ? 16 : 6, height: 36);
      },
    );
  }

  Future<void> openFromWatchlist(String soulId) async {
    _controller.text = soulId;
    await saveSoulId(soulId);
    _updateUrl(soulId);
    await fetchSoulData(soulId);
  }

  Future<void> _triggerLoadSoul() async {
    final soulId = _controller.text.trim();
    if (soulId.isEmpty) return;
    FocusScope.of(context).unfocus();
    await saveSoulId(soulId);
    _updateUrl(soulId);
    await fetchSoulData(soulId);
  }

  Future<void> _openTileOrderDialog() async {
    final working = List<String>.from(_tileOrder);
    final saved = await showDialog<List<String>>(
      context: context,
      builder: (context) {
        return AlertDialog(
          title: const Text('Tile Priority'),
          content: SizedBox(
            width: 420,
            child: ReorderableListView.builder(
              shrinkWrap: true,
              itemCount: working.length,
              onReorder: (oldIndex, newIndex) {
                if (newIndex > oldIndex) newIndex--;
                final item = working.removeAt(oldIndex);
                working.insert(newIndex, item);
              },
              itemBuilder: (context, index) {
                final key = working[index];
                return ListTile(
                  key: ValueKey(key),
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.drag_indicator_rounded),
                  title: Text(_tileTitle(key)),
                );
              },
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, working),
              child: const Text('Save'),
            ),
          ],
        );
      },
    );
    if (saved == null) return;
    setState(() => _tileOrder = saved);
    await _persistTileOrder();
  }

  String _tileTitle(String key) {
    switch (key) {
      case 'current_hold':
        return 'Current Hold';
      case 'next_reward':
        return 'Next Reward';
      case 'available':
        return 'Available';
      case 'claimed':
        return 'Claimed';
      default:
        return key;
    }
  }

  void _updateUrl(String soulId) {
    if (!kIsWeb) return;
    final newUrl = Uri.base.replace(queryParameters: {'soulid': soulId});
    html.window.history.pushState(null, 'Soul Info', newUrl.toString());
  }

  Future<void> openUrl(String url) async {
    final uri = Uri.parse(url);
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri);
    } else {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('❌ Cannot open $url')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final updatedText = _lastUpdatedAt == null
        ? 'No updates yet'
        : 'Updated ${_lastUpdatedAt!.hour.toString().padLeft(2, '0')}:${_lastUpdatedAt!.minute.toString().padLeft(2, '0')}';
    final scaffold = Scaffold(
      appBar: AppBar(
        backgroundColor: AppColors.gradientTop,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        toolbarHeight: 70,
        titleSpacing: 16,
        title: Align(
          alignment: Alignment.centerRight,
          child: SoulTopBar(
            soulId: _loadedSoulId,
            onPriceLoaded: (price) {
              if (mounted) setState(() => _wbtPrice = price);
            },
          ),
        ),
      ),
      body: SafeArea(
        child: Stack(
          children: [
            Positioned.fill(
              child: DecoratedBox(
                decoration: const BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [AppColors.gradientTop, AppColors.gradientBottom],
                  ),
                ),
              ),
            ),
            Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 1100),
                child: Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 8,
                      ),
                      child: SoulControls(
                        controller: _controller,
                        focusNode: _soulIdFocusNode,
                        loading: loading,
                        onSubmitted: (_) => _triggerLoadSoul(),
                        onLoadPressed: _triggerLoadSoul,
                        onExplorerPressed: () {
                          final soulId = _controller.text;
                          openUrl(UrlUtils.getSoulExplorerUrl(soulId));
                        },
                        onClaimPressed: () {
                          openUrl(AppConstants.claimContractUrl);
                        },
                        onAddCalendarPressed: () {
                          final rewardAmount =
                              double.tryParse(
                                soulData?['nextRewardAmount']?.toString() ??
                                    '0.0',
                              ) ??
                              0.0;
                          final startDateTime =
                              DateTime.tryParse(
                                soulData?['nextRewardStartAt'] ?? '',
                              )?.toUtc() ??
                              DateTime.now().toUtc();

                          final calendarUrl = UrlUtils.getCalendarUrl(
                            startDateTime: startDateTime,
                            rewardAmount: rewardAmount,
                          );

                          if (kIsWeb) {
                            html.window.open(calendarUrl, '_blank');
                          } else {
                            openUrl(calendarUrl);
                          }
                        },
                        onAddToWatchlistPressed: () {
                          addCurrentToWatchlist();
                        },
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.history_rounded,
                            size: 14,
                            color: AppColors.textMuted,
                          ),
                          const SizedBox(width: 6),
                          Text(
                            loading && soulData != null
                                ? 'Updating… · $updatedText'
                                : updatedText,
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.textMuted,
                            ),
                          ),
                          const Spacer(),
                          IconButton(
                            tooltip: 'Reorder tiles',
                            onPressed: _openTileOrderDialog,
                            icon: const Icon(
                              Icons.reorder_rounded,
                              size: 18,
                              color: AppColors.textMuted,
                            ),
                          ),
                          if (_lastError != null)
                            Text(
                              soulData == null
                                  ? 'Unable to load live data'
                                  : 'Update failed; showing previous data',
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.warning,
                              ),
                            ),
                        ],
                      ),
                    ),
                    if (_watchlist.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(
                          left: 16,
                          right: 16,
                          top: 10,
                        ),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 140),
                          padding: const EdgeInsets.all(6),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(14),
                            border: _draggingWatchId != null
                                ? Border.all(
                                    color: AppColors.primary.withValues(
                                      alpha: 0.7,
                                    ),
                                  )
                                : Border.all(color: Colors.transparent),
                            color: _draggingWatchId != null
                                ? AppColors.primary.withValues(alpha: 0.06)
                                : Colors.transparent,
                          ),
                          child: Align(
                            alignment: Alignment.centerLeft,
                            child: SingleChildScrollView(
                              scrollDirection: Axis.horizontal,
                              child: Row(
                                children: [
                                  for (
                                    var index = 0;
                                    index <= _watchlist.length;
                                    index++
                                  ) ...[
                                    _buildWatchDropZone(index),
                                    if (index < _watchlist.length)
                                      Builder(
                                        builder: (context) {
                                          final id = _watchlist[index];
                                          final isSelected =
                                              id == _controller.text.trim();
                                          final isDragging =
                                              _draggingWatchId == id;
                                          final chip = InputChip(
                                            selected: isSelected,
                                            selectedColor: AppColors.primary
                                                .withValues(alpha: 0.25),
                                            backgroundColor: AppColors.bg,
                                            side: const BorderSide(
                                              color: AppColors.borderMuted,
                                            ),
                                            label: Text(
                                              'Soul #$id',
                                              style: TextStyle(
                                                color: isSelected
                                                    ? AppColors.text
                                                    : AppColors.textMuted,
                                                fontWeight: FontWeight.w600,
                                              ),
                                            ),
                                            onPressed: () =>
                                                openFromWatchlist(id),
                                            onDeleted: () =>
                                                removeFromWatchlist(id),
                                            deleteIcon: Icon(
                                              Icons.close,
                                              size: 16,
                                              color: isSelected
                                                  ? AppColors.text
                                                  : AppColors.textMuted,
                                            ),
                                            deleteButtonTooltipMessage:
                                                'Remove',
                                          );
                                          return Padding(
                                            padding: const EdgeInsets.only(
                                              right: 8,
                                            ),
                                            child: LongPressDraggable<String>(
                                              key: ValueKey(
                                                'watch-draggable-$id',
                                              ),
                                              data: id,
                                              feedback: Material(
                                                color: Colors.transparent,
                                                child: chip,
                                              ),
                                              dragAnchorStrategy:
                                                  pointerDragAnchorStrategy,
                                              onDragStarted: () => setState(() {
                                                _draggingWatchId = id;
                                                _lastWatchHoverTargetIndex =
                                                    null;
                                                _watchlistOrderDirty = false;
                                              }),
                                              onDraggableCanceled: (_, __) {
                                                setState(() {
                                                  _draggingWatchId = null;
                                                  _lastWatchHoverTargetIndex =
                                                      null;
                                                });
                                                if (_watchlistOrderDirty) {
                                                  _persistWatchlist();
                                                  _watchlistOrderDirty = false;
                                                }
                                              },
                                              onDragEnd: (_) {
                                                setState(() {
                                                  _draggingWatchId = null;
                                                  _lastWatchHoverTargetIndex =
                                                      null;
                                                });
                                                if (_watchlistOrderDirty) {
                                                  _persistWatchlist();
                                                  _watchlistOrderDirty = false;
                                                }
                                              },
                                              childWhenDragging: Opacity(
                                                opacity: 0.35,
                                                child: chip,
                                              ),
                                              child: Opacity(
                                                opacity: isDragging ? 0.4 : 1.0,
                                                child: chip,
                                              ),
                                            ),
                                          );
                                        },
                                      ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    const SizedBox(height: 8),
                    if (loading && soulData == null)
                      const Expanded(
                        child: Center(child: ShimmerPlaceholderList()),
                      )
                    else if (soulData != null)
                      Expanded(
                        child: RefreshIndicator(
                          color: AppColors.primary,
                          backgroundColor: AppColors.bg,
                          onRefresh: () async {
                            await fetchSoulData(_controller.text);
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 16),
                            child: SoulCardsList(
                              wbtPrice: _wbtPrice,
                              soulData: soulData!,
                              futureRewards: futureRewards,
                              timeLeft: _timeLeft,
                              tileOrder: _tileOrder,
                            ),
                          ),
                        ),
                      )
                    else
                      Expanded(
                        child: ListView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          children: const [
                            SizedBox(height: 72),
                            _EmptyStateCard(),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );

    return Shortcuts(
      shortcuts: const <ShortcutActivator, Intent>{
        SingleActivator(LogicalKeyboardKey.enter): _LoadSoulIntent(),
        SingleActivator(LogicalKeyboardKey.slash): _FocusSoulInputIntent(),
      },
      child: Actions(
        actions: <Type, Action<Intent>>{
          _LoadSoulIntent: CallbackAction<_LoadSoulIntent>(
            onInvoke: (_) {
              _triggerLoadSoul();
              return null;
            },
          ),
          _FocusSoulInputIntent: CallbackAction<_FocusSoulInputIntent>(
            onInvoke: (_) {
              if (!_soulIdFocusNode.hasFocus) {
                _soulIdFocusNode.requestFocus();
              }
              return null;
            },
          ),
        },
        child: Focus(
          autofocus: true,
          child: GestureDetector(
            onTap: () => FocusScope.of(context).unfocus(),
            behavior: HitTestBehavior.opaque,
            child: scaffold,
          ),
        ),
      ),
    );
  }
}

class _LoadSoulIntent extends Intent {
  const _LoadSoulIntent();
}

class _FocusSoulInputIntent extends Intent {
  const _FocusSoulInputIntent();
}

class _EmptyStateCard extends StatelessWidget {
  const _EmptyStateCard();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Container(
        padding: const EdgeInsets.all(24),
        decoration: BoxDecoration(
          color: AppColors.glass,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: AppColors.borderMuted),
        ),
        child: const Column(
          children: [
            Icon(
              Icons.search_off_rounded,
              size: 36,
              color: AppColors.textMuted,
            ),
            SizedBox(height: 12),
            Text(
              'No Soul data loaded',
              style: TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w700,
                color: AppColors.text,
              ),
            ),
            SizedBox(height: 6),
            Text(
              'Enter Soul ID and press "Load Soul Data".',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 13, color: AppColors.textMuted),
            ),
          ],
        ),
      ),
    );
  }
}
