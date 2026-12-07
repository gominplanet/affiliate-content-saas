<?php if (!defined('ABSPATH')) exit;
/* The post sidebar: newsletter (top), Pick of the Day, widgets, the creator's
   sidebar banners (shuffled and capped in the browser, so full-page caching
   still varies them), newsletter (bottom). Shared by single.php and every
   look's own post page, so a look can never lose the banners or the pick. */
?>
<?php
      // 0. Newsletter — TOP slot. Renders before everything else when the
      //    creator picks "Top of sidebar" on the dashboard.
      echo mvp_affiliate_render_newsletter_at('sidebar', 'top');

      // 1. Pick of the Day
      echo mvp_affiliate_render_pick_of_day('sidebar');

      // 2. Render dynamic sidebar widgets (registered in functions.php)
      if (is_active_sidebar('sidebar-1')) {
          dynamic_sidebar('sidebar-1');
      }

      // 3. Render MVP Affiliate sidebar ad blocks. Enabled banners are all output;
      //    the browser shuffles (rotate) and caps (show N) on each load so it works
      //    under full-page caching. No-JS fallback: all enabled banners show in order.
      $side_blocks = mvp_affiliate_sidebar_blocks_display();
      if (!empty($side_blocks)) {
          // Render each enabled block first and DROP the empties (image block
          // with no imageUrl, html block with no html). If we wrapped those in
          // .mvp-sidebar-ad-item anyway they'd occupy shuffle/cap slots — which
          // is why "show 3" sometimes showed 1: two of the slots were blank.
          $side_html = array();
          foreach ($side_blocks as $block) {
              $b = mvp_affiliate_render_block($block);
              if (trim($b) !== '') {
                  $side_html[] = $b;
              }
          }
      }
      if (!empty($side_html)) {
          $side_rotate = mvp_affiliate_sidebar_rotate() ? '1' : '0';
          $side_show   = mvp_affiliate_sidebar_show_count();
          echo '<div class="mvp-sidebar-ads" data-rotate="' . esc_attr($side_rotate) . '" data-show="' . esc_attr((string) $side_show) . '">';
          foreach ($side_html as $b) {
              echo '<div class="mvp-sidebar-ad-item">' . $b . '</div>';
          }
          echo '</div>';
          if ($side_rotate === '1' || $side_show > 0) {
              ?>
              <script>
              (function(){
                var box = document.querySelector('.mvp-sidebar-ads');
                if (!box) return;
                var items = [].slice.call(box.children);
                if (box.getAttribute('data-rotate') === '1') {
                  for (var i = items.length - 1; i > 0; i--) {
                    var j = Math.floor(Math.random() * (i + 1));
                    var t = items[i]; items[i] = items[j]; items[j] = t;
                  }
                  items.forEach(function (el) { box.appendChild(el); });
                }
                var show = parseInt(box.getAttribute('data-show'), 10) || 0;
                if (show > 0) {
                  [].slice.call(box.children).forEach(function (el, idx) {
                    if (idx >= show) el.style.display = 'none';
                  });
                }
              })();
              </script>
              <?php
          }
      }

      // 4. Newsletter — BOTTOM slot (default). Renders after everything
      //    else when the creator picks "After other ads" (or hasn't
      //    chosen a slot at all). Silent no-op when newsletter is off.
      echo mvp_affiliate_render_newsletter_at('sidebar', 'bottom');
?>
